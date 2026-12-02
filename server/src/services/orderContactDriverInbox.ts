import {createHmac} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {orderContactEventFields,type ContactActor,type OrderContactEvent} from './orderContactLifecycle.ts';
import {projectCompleteContactHistory} from './orderContactReadGate.ts';
import {projectDriverContactView,validDriverViewProof,sameDriverViewProof,type ContactDriverViewAuthority,type DriverContactView} from './orderContactDriverView.ts';

const maxCandidates=25;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const scopes=['global','actor','session'] as const;
export type ContactInboxItem={orderNumber:string;view:DriverContactView};
export type ContactInboxCaps=Readonly<Record<typeof scopes[number],number>>;
type Config={caps:ContactInboxCaps;identityKey:Buffer;authority:ContactDriverViewAuthority;
  verifiedDeployment(q:Queryable):Promise<boolean>};
class Denied extends Error{}
const validCap=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=1_000_000;
async function session(q:Queryable,a:ContactActor){
  return q.one<{owner_id:string}>(`select u.owner_id::text as owner_id from public.users u
    join public.sessions s on s.user_id=u.id and s.token_hash=$2
    where u.id=$1 and u.roles=array['driver']::text[] and u.owner_id is not null
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.admin_preview_until is null and s.expires_at>clock_timestamp() for share of u,s`,[a.userId,a.sessionHash]);
}
async function clock(q:Queryable):Promise<number>{
  const r=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
  if(typeof r?.ms!=='string'||!/^[1-9][0-9]{0,15}$/.test(r.ms))throw new Denied();
  const n=Number(r.ms);if(!Number.isSafeInteger(n)||n>8_640_000_000_000_000)throw new Denied();
  return n;
}
async function candidates(q:Queryable,a:ContactActor,owner:string):Promise<string[]>{
  const rows=await q.query<{order_id:string}>(`select distinct o.id::text as order_id
    from public.order_contact_events e
    join public.orders o on o.id=e.order_id and o.client_id=$2
    join public.vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id and v.driver_id=$1
    where e.contact_id=$1 and e.role='driver' and e.action='propose'
      and o.status in ('accepted','en_route')
      and o.service in ('electric','diag','air','autonomy','tyre','hydraulics','tow')
    order by order_id limit $3`,[a.userId,owner,maxCandidates+1]);
  const ids=rows.map(r=>r.order_id);
  if(ids.length>maxCandidates||!ids.every(uuid)||new Set(ids).size!==ids.length)throw new Denied();
  return ids.sort();
}
/** Dedicated narrow invitation inbox, never a generic order archive. All returned
 * items are the driver's own current invitation with no payment/owner details.
 * Limits are independent of per-order read/change/withdraw counters. */
export class OrderContactDriverInbox{
  private key:Buffer;
  private caps:ContactInboxCaps;
  private gate:Config['verifiedDeployment'];
  private authority:ContactDriverViewAuthority;
  constructor(private db:Db,c:Config){
    if(db.driver!=='pg'||typeof c?.verifiedDeployment!=='function'||typeof c.authority?.authorize!=='function'||
      !Buffer.isBuffer(c.identityKey)||c.identityKey.length!==32||!scopes.every(s=>validCap(c.caps?.[s])))
      throw Error('canonical inbox config required');
    this.key=Buffer.from(c.identityKey);this.caps={...c.caps};
    this.gate=c.verifiedDeployment.bind(c);this.authority=c.authority;
  }
  private digest(scope:string,...parts:string[]){
    return createHmac('sha256',this.key).update(JSON.stringify(['contact-inbox-v1',scope,...parts])).digest('hex');
  }
  private async reserve(a:ContactActor):Promise<string|null>{
    return this.db.tx(async q=>{
      if(await this.gate(q)!==true)return null;
      const s=await session(q,a);if(!s||!uuid(s.owner_id)||s.owner_id===a.userId)return null;
      const minute=Math.floor(await clock(q)/60000);
      if(minute<1)throw new Denied();
      const keys={global:'0'.repeat(64),actor:this.digest('actor',a.userId),
        session:this.digest('session',a.userId,a.sessionHash)};
      for(const scope of scopes){
        const row=await q.one<{used:number}>(`insert into public.order_contact_driver_budgets(lane,scope,identity,bucket,used)
          values('inbox',$1,$2,$3,1) on conflict(lane,scope,identity,bucket) do update
          set used=order_contact_driver_budgets.used+1 where order_contact_driver_budgets.used<$4 returning used`,
          [scope,keys[scope],minute,this.caps[scope]]);
        if(!row||!validCap(row.used)||row.used>this.caps[scope])throw new Denied();
      }
      const last=await session(q,a);
      if(last?.owner_id!==s.owner_id||await this.gate(q)!==true||Math.floor(await clock(q)/60000)!==minute)
        throw new Denied();
      return s.owner_id;
    });
  }
  async read(actor:ContactActor):Promise<ContactInboxItem[]|null>{
    if(!uuid(actor?.userId)||typeof actor.sessionHash!=='string'||!/^[a-f0-9]{64}$/.test(actor.sessionHash))return null;
    const a={userId:actor.userId,sessionHash:actor.sessionHash};
    try{
      const owner=await this.reserve(a);if(!owner)return null;
      return await this.db.tx(async q=>{
        if(await this.gate(q)!==true)return null;
        const ids=await candidates(q,a,owner);
        // All per-order advisory locks acquired in stable order before
        // participant/session row locks; no network calls under these locks.
        for(const id of ids)await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['order-contact:'+id]);
        if((await session(q,a))?.owner_id!==owner)return null;
        const start=await clock(q),snapshots:{id:string;proof:NonNullable<Awaited<ReturnType<ContactDriverViewAuthority['authorize']>>>;rows:OrderContactEvent[]}[]=[];
        for(const id of ids){
          const p=await this.authority.authorize(q,{...a},id);
          if(!validDriverViewProof(p,a,id)||p.viewer!=='driver'||p.scope.clientId!==owner)return null;
          const rows=await q.query<OrderContactEvent>('select '+orderContactEventFields+
            ' from public.order_contact_events where order_id=$1 order by assignment_id,revision limit $2',[id,301]);
          if(rows.length>300)return null;
          snapshots.push({id,proof:structuredClone(p),rows});
        }
        // Detect changed list/participant before returning any result.
        if(JSON.stringify(await candidates(q,a,owner))!==JSON.stringify(ids))return null;
        for(const item of snapshots){
          const p=await this.authority.authorize(q,{...a},item.id);
          if(!validDriverViewProof(p,a,item.id)||!sameDriverViewProof(item.proof,p))return null;
        }
        if((await session(q,a))?.owner_id!==owner||await this.gate(q)!==true)return null;
        const at=await clock(q);if(at<start)return null;
        const out:ContactInboxItem[]=[];
        for(const item of snapshots){
          // An old or revoked slot is legitimately absent. Corrupt history
          // is not equivalent to empty, and suppresses the complete list.
          const assignments=projectCompleteContactHistory(item.proof.scope,item.rows,at);
          if(!assignments)return null;
          const slot=assignments.find(x=>x.role==='driver'&&x.state!=='revoked');
          if(!slot)continue;
          const v=projectDriverContactView(item.proof,item.rows,at);
          if(!v||v.viewer!=='driver'||v.contactId!==a.userId||v.state==='empty')return null;
          const label=await q.one<{number:string}>('select number::text as number from public.orders where id=$1',[item.id]);
          if(typeof label?.number!=='string'||!/^[1-9][0-9]{0,18}$/.test(label.number))return null;
          out.push({orderNumber:label.number,view:v});
        }
        return out;
      });
    }catch{return null;}
  }
}
