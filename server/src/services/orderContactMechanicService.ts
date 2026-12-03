import {createHmac} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {contactActor,contactId,contactDbClock,completeContactEvents,sameMechanicProof,
  type MechanicContactAuthority,type MechanicProof} from './orderContactMechanicAuthority.ts';
import {OrderContactLifecycle,parseOrderContactCommand,type ContactActor,type OrderContactCommand,type ContactLifecycleAuthority} from './orderContactLifecycle.ts';
import {HttpError,notFound,conflict} from '../http/router.ts';

export type MechanicView={
  orderId:string;scopeEpoch:string;viewer:'owner'|'mechanic';state:'empty'|'pending'|'accepted'|'expired';
  contactId:string|null;assignmentId:string|null;revision:0|1|2;expiresAt:number|null;
  candidates:{contactId:string;name:string}[];canPropose:boolean;canAccept:boolean;canRevoke:boolean;
};
export type MechanicInboxItem={orderNumber:string;view:MechanicView};
type Ack={assignmentId:string;requestId:string;recordedRevision:number;recordedAction:'propose'|'accept'|'revoke'};
const scopes=['global','actor','session','actor_order'] as const;
const lanes=['mechanic_read','mechanic_change','mechanic_withdraw','mechanic_inbox'] as const;
type Lane=typeof lanes[number];type Scope=typeof scopes[number];
export type MechanicCaps=Readonly<Record<Lane,Readonly<Record<Scope,number>>>>;
type Config={authority:MechanicContactAuthority;lifecycle:ContactLifecycleAuthority;
  verifiedDeployment(q:Queryable):Promise<boolean>;caps:MechanicCaps;identityKey:Buffer};
class Denied extends Error{}
const validCap=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=1&&n<=1_000_000;
const lock=(q:Queryable,id:string)=>q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['order-contact:'+id]);
const unavailable=()=>new HttpError(503,'contact_unavailable','Состояние не подтверждено. Обновите раздел.');
async function actorSession(q:Queryable,a:ContactActor){
  return q.one<{id:string}>(`select u.id::text as id from public.users u join public.sessions s on s.user_id=u.id
    where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
      and u.owner_id is null and u.roles in (array['client']::text[],array['driver']::text[])
      and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null for share of u,s`,[a.userId,a.sessionHash]);
}
async function membership(q:Queryable,a:ContactActor){
  const rows=await q.query<{id:string;organization_id:string}>(`select m.id::text,m.organization_id::text
    from public.fleet_organization_memberships m where m.user_id=$1 and m.member_role='mechanic'
      and m.ended_at is null order by m.id limit 2 for share`,[a.userId]);
  return rows.length===1&&contactId(rows[0].id)&&contactId(rows[0].organization_id)?rows[0]:null;
}
type History=NonNullable<Awaited<ReturnType<typeof completeContactEvents>>>;
export function projectMechanicView(p:MechanicProof,h:History,at:number):MechanicView|null{
  const current=h.assignments.filter(x=>x.role==='mechanic'&&x.state!=='revoked');
  if(current.length>1)return null;
  const slot=current[0];
  const base={orderId:p.scope.orderId,scopeEpoch:p.scope.scopeEpoch,viewer:p.viewer};
  if(!slot){
    if(p.viewer!=='owner'||!p.activeOrder)return null;
    return {...base,state:'empty',contactId:null,assignmentId:null,revision:0,expiresAt:null,
      candidates:p.candidates.map(c=>({contactId:c.contactId,name:c.name})),
      canPropose:p.candidates.length>0,canAccept:false,canRevoke:false};
  }
  if(!p.candidates.some(x=>x.contactId===slot.contactId)||p.viewer==='mechanic'&&slot.contactId!==p.actorId||
    (slot.revision!==1&&slot.revision!==2)||(slot.state!=='pending'&&slot.state!=='accepted'))return null;
  const expired=slot.expiresAt<=at;
  return {...base,state:expired?'expired':slot.state,contactId:slot.contactId,assignmentId:slot.assignmentId,
    revision:slot.revision,expiresAt:slot.expiresAt,candidates:p.viewer==='owner'?
      p.candidates.filter(c=>c.contactId===slot.contactId).map(c=>({contactId:c.contactId,name:c.name})):[],
    canPropose:false,canAccept:!expired&&slot.state==='pending'&&p.viewer==='mechanic'&&p.activeOrder,canRevoke:true};
}
export class OrderContactMechanicService{
  private key:Buffer;private caps:MechanicCaps;private gate:Config['verifiedDeployment'];
  private authority:MechanicContactAuthority;private lifecycle:OrderContactLifecycle;
  constructor(private db:Db,c:Config){
    if(db.driver!=='pg'||typeof c?.authority?.current!=='function'||typeof c.lifecycle?.authorize!=='function'||
      typeof c.verifiedDeployment!=='function'||!Buffer.isBuffer(c.identityKey)||c.identityKey.length!==32||
      !lanes.every(l=>scopes.every(s=>validCap(c.caps?.[l]?.[s]))))throw Error('canonical mechanic contact config required');
    this.key=Buffer.from(c.identityKey);
    this.caps=Object.fromEntries(lanes.map(l=>[l,{...c.caps[l]}])) as MechanicCaps;
    this.gate=c.verifiedDeployment.bind(c);this.authority=c.authority;
    this.lifecycle=new OrderContactLifecycle(db,c.lifecycle);
  }
  private digest(scope:string,...parts:string[]){
    return createHmac('sha256',this.key).update(JSON.stringify(['mechanic-contact-v1',scope,...parts])).digest('hex');
  }
  private async budget(q:Queryable,a:ContactActor,lane:Lane,orderId:string|null,at:number){
    const minute=Math.floor(at/60000);
    if(minute<1)throw new Denied();
    const keys={global:'0'.repeat(64),actor:this.digest('actor',a.userId),session:this.digest('session',a.userId,a.sessionHash),
      actor_order:orderId?this.digest('actor_order',a.userId,orderId):null};
    for(const s of scopes){
      if(keys[s]===null)continue;
      const r=await q.one<{used:number}>(`insert into public.order_contact_driver_budgets(lane,scope,identity,bucket,used)
        values($1,$2,$3,$4,1) on conflict(lane,scope,identity,bucket) do update
        set used=order_contact_driver_budgets.used+1 where order_contact_driver_budgets.used<$5 returning used`,
        [lane,s,keys[s],minute,this.caps[lane][s]]);
      if(!r||!validCap(r.used)||r.used>this.caps[lane][s])throw new Denied();
    }
    return minute;
  }
  private async reserve(a:ContactActor,orderId:string,lane:Lane,c?:OrderContactCommand){
    return this.db.tx(async q=>{
      await lock(q,orderId);
      const first=await this.authority.current(q,a,orderId,lane==='mechanic_withdraw');
      if(!first)return false;
      if(c&&(first.scope.scopeEpoch!==c.scopeEpoch||!first.candidates.some(x=>x.contactId===c.contactId)||
        (c.action==='propose'?first.viewer!=='owner':c.action==='accept'?first.viewer!=='mechanic'||a.userId!==c.contactId:
          first.viewer!=='owner'&&a.userId!==c.contactId)))return false;
      const minute=await this.budget(q,a,lane,orderId,await contactDbClock(q));
      const last=await this.authority.current(q,a,orderId,lane==='mechanic_withdraw');
      if(!last||!sameMechanicProof(first,last)||Math.floor(await contactDbClock(q)/60000)!==minute||
        await this.gate(q)!==true)throw new Denied();
      return true;
    });
  }
  private async snapshot(q:Queryable,a:ContactActor,orderId:string){
    const start=await contactDbClock(q),first=await this.authority.current(q,a,orderId,true);
    if(!first||!first.activeOrder)return null;
    const h=await completeContactEvents(q,first.scope,await contactDbClock(q));if(!h)return null;
    const last=await this.authority.current(q,a,orderId,true);
    if(!last||!sameMechanicProof(first,last))return null;
    const at=await contactDbClock(q);
    if(at<start)return null;
    return projectMechanicView(last,h,at);
  }
  async view(a:ContactActor,orderId:string):Promise<MechanicView|null>{
    if(!contactActor(a)||!contactId(orderId))return null;
    try{
      if(!await this.reserve(a,orderId,'mechanic_read'))return null;
      return this.db.tx(async q=>{
        await lock(q,orderId);
        return this.snapshot(q,a,orderId);
      });
    }catch{return null;}
  }
  async execute(a:ContactActor,raw:unknown):Promise<Ack>{
    const c=parseOrderContactCommand(raw);
    if(!contactActor(a)||c.role!=='mechanic')throw notFound();
    let dispatched=false,acknowledged=false;
    try{
      if(!await this.reserve(a,c.orderId,c.action==='revoke'?'mechanic_withdraw':'mechanic_change',c))throw notFound();
      dispatched=true;
      const ack=await this.lifecycle.execute({...a},c);
      acknowledged=true;
      if(ack.assignmentId!==c.assignmentId||ack.requestId!==c.requestId||ack.recordedRevision!==c.expectedRevision+1||ack.recordedAction!==c.action)throw unavailable();
      const disclosed=await this.db.tx(async q=>{
        await lock(q,c.orderId);
        const first=await this.authority.current(q,a,c.orderId,c.action==='revoke');
        if(!first||first.scope.scopeEpoch!==c.scopeEpoch||!first.candidates.some(x=>x.contactId===c.contactId))return false;
        const h=await completeContactEvents(q,first.scope,await contactDbClock(q));if(!h)return false;
        const last=await this.authority.current(q,a,c.orderId,c.action==='revoke');
        if(!last||!sameMechanicProof(first,last))return false;
        const matches=h.rows.filter(e=>e.request_id===c.requestId);
        if(matches.length!==1)return false;
        const e=matches[0];
        return e.order_id===c.orderId&&e.client_id===last.scope.clientId&&e.vehicle_id===last.scope.vehicleId&&
          e.scope_epoch===c.scopeEpoch&&e.actor_id===a.userId&&e.assignment_id===c.assignmentId&&e.contact_id===c.contactId&&
          e.role==='mechanic'&&e.action===c.action&&e.revision===c.expectedRevision+1&&
          (c.action!=='propose'||e.expires_ms===String(c.expiresAt))&&await this.gate(q)===true;
      });
      if(!disclosed)throw unavailable();
      return ack;
    }catch(e){
      if(!dispatched&&e instanceof HttpError&&e.status===404)throw e;
      // Only a lifecycle conflict before an ACK is a definite conflict. A
      // suppressed post-commit result is always ambiguous to the browser.
      if(dispatched&&!acknowledged&&e instanceof HttpError&&e.status===409)throw conflict('contact_conflict','Обновите назначение.');
      throw unavailable();
    }
  }
  private async inboxCandidates(q:Queryable,a:ContactActor,org:string){
    const rows=await q.query<{order_id:string}>(`select distinct o.id::text as order_id
      from public.order_contact_events e join public.orders o on o.id=e.order_id
      join public.vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
      join public.fleet_organizations f on f.created_by=o.client_id and f.id=$2
      join public.fleet_organization_memberships m on m.organization_id=f.id and m.user_id=$1
        and m.member_role='mechanic' and m.ended_at is null
      join public.fleet_organization_vehicle_scopes s on s.membership_id=m.id and s.vehicle_id=v.id
        and s.legacy_owner_id=o.client_id and s.revoked_at is null and s.invalidated_at is null
      where e.contact_id=$1 and e.role='mechanic' and e.action='propose'
        and o.status in ('accepted','en_route','arrived','working')
        and o.service in ('electric','diag','air','autonomy','tyre','hydraulics','tow')
      order by order_id limit 26`,[a.userId,org]);
    const ids=rows.map(r=>r.order_id);
    if(ids.length>25||!ids.every(contactId)||new Set(ids).size!==ids.length)throw new Denied();
    return ids.sort();
  }
  async inbox(a:ContactActor):Promise<MechanicInboxItem[]|null>{
    if(!contactActor(a))return null;
    try{
      const m=await this.db.tx(async q=>{
        if(await this.gate(q)!==true||(await actorSession(q,a))?.id!==a.userId)return null;
        const first=await membership(q,a);if(!first)return null;
        const minute=await this.budget(q,a,'mechanic_inbox',null,await contactDbClock(q));
        const last=await membership(q,a);
        if(!last||last.id!==first.id||last.organization_id!==first.organization_id||await this.gate(q)!==true||
          Math.floor(await contactDbClock(q)/60000)!==minute)throw new Denied();
        return first;
      });
      if(!m)return null;
      return this.db.tx(async q=>{
        if(await this.gate(q)!==true)return null;
        const ids=await this.inboxCandidates(q,a,m.organization_id);
        for(const id of ids)await lock(q,id);
        const snapshots:{id:string;proof:MechanicProof;history:History;number:string}[]=[];
        for(const id of ids){
          const p=await this.authority.current(q,a,id);
          if(!p||p.viewer!=='mechanic'||p.organizationId!==m.organization_id||
            !p.candidates.some(c=>c.contactId===a.userId&&c.membershipId===m.id))return null;
          const h=await completeContactEvents(q,p.scope,await contactDbClock(q));if(!h)return null;
          const label=await q.one<{number:string}>('select number::text as number from public.orders where id=$1',[id]);
          if(!label||!/^[1-9][0-9]{0,18}$/.test(label.number))return null;
          snapshots.push({id,proof:p,history:h,number:label.number});
        }
        if(JSON.stringify(await this.inboxCandidates(q,a,m.organization_id))!==JSON.stringify(ids))return null;
        for(const s of snapshots){
          const last=await this.authority.current(q,a,s.id);
          if(!last||!sameMechanicProof(s.proof,last))return null;
        }
        const current=await membership(q,a);
        if(current?.id!==m.id||current.organization_id!==m.organization_id||
          (await actorSession(q,a))?.id!==a.userId||await this.gate(q)!==true)return null;
        const at=await contactDbClock(q),out:MechanicInboxItem[]=[];
        for(const s of snapshots){
          const slot=s.history.assignments.find(x=>x.role==='mechanic'&&x.state!=='revoked');
          if(!slot||slot.contactId!==a.userId)continue;
          const view=projectMechanicView(s.proof,s.history,at);
          if(!view||view.viewer!=='mechanic'||view.contactId!==a.userId||view.candidates.length!==0)return null;
          out.push({orderNumber:s.number,view});
        }
        return out;
      });
    }catch{return null;}
  }
}
