import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,notFound} from '../http/router.ts';
import {type RoadCustomerOrder,RoadConnectivityNotes,type ConnectivityPolicy} from './roadConnectivityNotes.ts';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ACTIVE=new Set(['accepted','en_route','arrived','working','awaiting_confirmation']);
const ROAD=new Set(['electric','diag','air','autonomy','tyre','hydraulics','tow']);
type NoteRow={request_id:string;observation:'weak'|'none'|'restored';observed_at:Date|string;recorded_at:Date|string;share_blocked:boolean};
type Grant={performer_id:string;revoked_at:Date|string|null};
type Order=RoadCustomerOrder;
function open(o:Order){return ROAD.has(o.service)&&ACTIVE.has(o.status)&&!!o.performer_id;}
function observation(n:NoteRow){return {observation:n.observation,observedAt:new Date(n.observed_at).toISOString(),
  recordedAt:new Date(n.recorded_at).toISOString(),source:'user_report' as const};}
export class RoadConnectivitySharing{
  constructor(private db:Db,private notes:RoadConnectivityNotes,private policy:ConnectivityPolicy,
    private now:()=>Date=()=>new Date()){
    if(db.driver!=='pg'||policy.shareWithPerformer!==true)throw new Error('Sharing disabled');
  }
  private fresh(n:NoteRow){
    const age=this.now().getTime()-new Date(n.observed_at).getTime();
    return Number.isFinite(age)&&age>=0&&age<=this.policy.maxAgeMs;
  }
  private async eligible(q:Queryable,id:string,service:string){
    const kind=service==='tow'?'tow':'master';
    return !!await q.one(`select p.user_id from performer_profiles p join users u on u.id=p.user_id
      where p.user_id=$1 and p.kind=$2 and $2=any(u.roles) and p.verification='approved'
      and u.status='active' and u.deleted_at is null
      and not (u.roles && array['admin','moderator','insurer']::text[])
      and (u.admin_preview_until is null or u.admin_preview_until>now()) for share of p,u`,[id,kind]);
  }
  private latest(q:Queryable,account:string,order:string){
    return q.one<NoteRow>(`select request_id,observation,observed_at,recorded_at,share_blocked from road_connectivity_notes
      where order_id=$1 and account_id=$2 order by observed_at desc,recorded_at desc,request_id desc limit 1`,[order,account]);
  }
  private grant(q:Queryable,account:string,order:string,note:string){
    return q.one<Grant>(`select performer_id,revoked_at from road_connectivity_sharing
      where order_id=$1 and account_id=$2 and request_id=$3`,[order,account,note]);
  }
  async own(account:string,orderId:string,session:string){
    return this.db.tx(async q=>{
      const o=await this.notes.authorizeCustomer(q,account,orderId,session);
      const n=await this.latest(q,account,orderId);
      if(!n)return {latest:null};
      const g=await this.grant(q,account,orderId,n.request_id);
      const target=open(o)&&!n.share_blocked&&this.fresh(n)&&o.performer_id&&
        await this.notes.currentVehicleScope(q,o)&&await this.eligible(q,o.performer_id,o.service)?o.performer_id:null;
      return {latest:{id:n.request_id,...observation(n),target,
        shared:!!g&&!g.revoked_at,canGrant:!g&&!!target}};
    });
  }
  async decide(account:string,orderId:string,session:string,noteId:string,raw:unknown){
    if(!UUID.test(noteId)||!raw||typeof raw!=='object'||Array.isArray(raw))throw bad('bad_road_share');
    const v=raw as Record<string,unknown>;
    const revoke=v.action==='revoke'&&Object.keys(v).length===1;
    const grant=v.action==='grant'&&Object.keys(v).length===2&&typeof v.performerId==='string'&&UUID.test(v.performerId);
    if(!revoke&&!grant)throw bad('bad_road_share');
    return this.db.tx(async q=>{
      const o=await this.notes.authorizeCustomer(q,account,orderId,session);
      const n=await q.one<NoteRow>(`select request_id,observation,observed_at,recorded_at,share_blocked from road_connectivity_notes
        where order_id=$1 and account_id=$2 and request_id=$3`,[orderId,account,noteId]);
      if(!n)throw notFound();
      const g=await this.grant(q,account,orderId,noteId);
      if(revoke){
        if(g&&!g.revoked_at)await q.query(`update road_connectivity_sharing set revoked_at=$4
          where order_id=$1 and account_id=$2 and request_id=$3`,[orderId,account,noteId,this.now()]);
        return {id:noteId,shared:false};
      }
      if(!open(o)||o.performer_id!==v.performerId||!o.performer_id||
        n.share_blocked||!this.fresh(n)||!await this.notes.currentVehicleScope(q,o)||!await this.eligible(q,o.performer_id,o.service))throw conflict('road_share_unavailable');
      if((await this.latest(q,account,orderId))?.request_id!==noteId)throw conflict('road_share_not_latest');
      if(g){
        if(g.revoked_at||g.performer_id!==o.performer_id)throw conflict('road_share_previous_decision');
        return {id:noteId,shared:true};
      }
      await q.query(`insert into road_connectivity_sharing(order_id,account_id,request_id,performer_id,granted_at)
        values($1,$2,$3,$4,$5)`,[orderId,account,noteId,o.performer_id,this.now()]);
      return {id:noteId,shared:true};
    });
  }
  async recipient(account:string,orderId:string,session:string){
    if(!UUID.test(account)||!UUID.test(orderId))throw notFound();
    if(!/^[a-f0-9]{64}$/.test(session))throw new HttpError(401,'unauthorized');
    return this.db.tx(async q=>{
      const o=await q.one<Order>(`select performer_id,client_id,created_by,vehicle_id,service,status
        from orders where id=$1 for update`,[orderId]);
      if(!o)throw notFound();
      if(o.performer_id!==account||!open(o)||!await this.eligible(q,account,o.service))throw forbidden();
      const s=await q.one('select user_id from sessions where token_hash=$1 and user_id=$2 and expires_at>now() for share',[session,account]);
      if(!s)throw new HttpError(401,'unauthorized');
      // At most the two canonical customer actors. A new assignee never sees an
      // earlier grant; a former driver must still satisfy current assignment.
      if(!await this.notes.currentVehicleScope(q,o))return {reports:[]};
      const ids=[...new Set([o.client_id,o.created_by])];
      const out:ReturnType<typeof observation>[]=[];
      for(const author of ids){
        const u=await q.one<{roles:string[];owner_id:string|null}>(`select roles,owner_id from users
          where id=$1 and status='active' and deleted_at is null
          and not (roles && array['admin','moderator','insurer']::text[])
          and (admin_preview_until is null or admin_preview_until>now()) for share`,[author]);
        if(!u)continue;
        if(author===o.client_id){
          if(!u.roles.includes('client')||u.roles.includes('driver')||u.owner_id)continue;
        }else{
          if(!u.roles.includes('driver')||u.owner_id!==o.client_id)continue;
          if(!await q.one(`select id from vehicles where owner_id=$1 and driver_id=$2
            and ($3::uuid is null or id=$3::uuid) limit 1 for share`,[o.client_id,author,o.vehicle_id]))continue;
        }
        const n=await this.latest(q,author,orderId);
        if(!n||n.share_blocked||!this.fresh(n))continue;
        const g=await this.grant(q,author,orderId,n.request_id);
        if(g&&!g.revoked_at&&g.performer_id===account)out.push(observation(n));
      }
      // Never infer that coverage has returned if another report contradicts it.
      return {reports:out.sort((a,b)=>b.observedAt.localeCompare(a.observedAt))};
    });
  }
}
