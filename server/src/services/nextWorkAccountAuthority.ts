import type {Queryable} from '../db/index.ts';
import type {InviteHintScope} from './nextWorkExistingInviteHint.ts';
import type {InviteHintResidualPolicy} from './nextWorkInviteEligibility.ts';
import type {InviteConsentActor,InviteConsentIntent,InviteConsentAuthority,InviteConsentReadAuthority} from './nextWorkInviteConsent.ts';
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const actor=(a:InviteConsentActor)=>uuid(a.performerId)&&typeof a.sessionHash==='string'&&/^[0-9a-f]{64}$/.test(a.sessionHash);
type Account={deletion_pending:boolean};
async function account(q:Queryable,a:InviteConsentActor):Promise<Account|null>{
  const r=await q.one<Account>(`
    select (u.delete_requested_at is not null) as deletion_pending
    from users u join sessions s on s.user_id=u.id
    join performer_profiles p on p.user_id=u.id
    where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp()
      and u.status='active' and u.deleted_at is null and u.admin_preview_until is null
      and 'master'=any(u.roles) and not ('admin'=any(u.roles) or 'moderator'=any(u.roles))
      and u.owner_id is null and p.kind='master'`,[a.performerId,a.sessionHash]);
  return r&&typeof r.deletion_pending==='boolean'?r:null;
}
/** Existing account/privacy facts. The injected independent self-service
 * intent/authorization provider remains mandatory, not a default allow. */
export class NextWorkAccountAuthority implements InviteConsentAuthority,InviteConsentReadAuthority{
  constructor(private readonly independent:InviteConsentAuthority&InviteConsentReadAuthority){}
  async permitsRead(q:Queryable,a:InviteConsentActor):Promise<boolean>{
    if(!actor(a))return false;
    try{return !!await account(q,a)&&await this.independent.permitsRead(q,a)===true&&!!await account(q,a);}
    catch{return false;}
  }
  async permitsChange(q:Queryable,a:InviteConsentActor,i:InviteConsentIntent):Promise<boolean>{
    if(!actor(a)||typeof i.enabled!=='boolean')return false;
    try{
      const first=await account(q,a);
      if(!first||(i.enabled&&first.deletion_pending)||await this.independent.permitsChange(q,a,i)!==true)return false;
      const last=await account(q,a);
      return !!last&&(!i.enabled||!last.deletion_pending);
    }catch{return false;}
  }
}
type VehicleProof={vehicle_id:string;client_id:string;created_by:string;brand:string;model:string|null;year:number|null;
  driver_id:string|null;creator_owner_id:string|null;relation:'owner'|'driver'};
async function vehicle(q:Queryable,s:InviteHintScope,d:string,o:string){
  const r=await q.one<VehicleProof>(`
    select v.id as vehicle_id,o.client_id,o.created_by,v.brand,v.model,v.year,
      v.driver_id,a.owner_id as creator_owner_id,
      case when o.created_by=o.client_id then 'owner' else 'driver' end as relation
      from orders o join order_dispatch d on d.order_id=o.id
      join vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
      join users c on c.id=o.client_id join users a on a.id=o.created_by
      where o.id=$1 and d.id=$2 and d.performer_id=$3 and o.status='searching'
        and o.performer_id is null and d.status='ringing' and d.sent_at is not null
        and d.ring_until>clock_timestamp()
        and a.status='active' and a.deleted_at is null and a.delete_requested_at is null
        and a.admin_preview_until is null and a.id<>$3
        and ( (a.id=c.id and a.owner_id is null) or
          (a.id<>c.id and a.owner_id=c.id and 'driver'=any(a.roles) and v.driver_id=a.id) )
        and c.status='active' and c.deleted_at is null and c.delete_requested_at is null
        and c.owner_id is null and o.client_id<>$3
        and o.brand=v.brand`,[o,d,s.performerId]);
  return r&&uuid(r.vehicle_id)&&uuid(r.client_id)&&uuid(r.created_by)&&r.created_by!==s.performerId&&r.client_id!==s.performerId&&
    (r.driver_id===null||uuid(r.driver_id))&&
    ((r.relation==='owner'&&r.created_by===r.client_id&&r.creator_owner_id===null)||
     (r.relation==='driver'&&r.created_by!==r.client_id&&r.creator_owner_id===r.client_id&&r.driver_id===r.created_by))&&
    typeof r.brand==='string'&&r.brand.trim()!==''?JSON.stringify(r):null;
}
/** Exact owner or currently assigned driver of the order vehicle. Reuse the
 * existing order-creation relationship; linked/parallel order, service area
 * and remaining canonical policy are independent. Not the full ACL. */
export class NextWorkVehicleAuthority implements InviteHintResidualPolicy{
  constructor(private readonly independent:InviteHintResidualPolicy){}
  async permits(q:Queryable,s:InviteHintScope,d:string,o:string):Promise<boolean>{
    if(!actor(s)||!uuid(s.completedOrderId)||!uuid(d)||!uuid(o)||o===s.completedOrderId)return false;
    try{
      const a=await account(q,s);
      if(!a||a.deletion_pending)return false;
      const v=await vehicle(q,s,d,o);
      if(!v||await this.independent.permits(q,s,d,o)!==true)return false;
      const b=await account(q,s);
      return !!b&&!b.deletion_pending&&await vehicle(q,s,d,o)===v;
    }catch{return false;}
  }
}
