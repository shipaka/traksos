import type { Queryable } from '../db/index.ts';
import type { Assignment, PartBinding } from '../domain/customerSuppliedParts.ts';
import type { CustomerPartsAuthority, PartsActor, PartsProof } from './customerSuppliedPartsStore.ts';
type LockedOrder={order_id:string;client_id:string;created_by:string;vehicle_id:string|null;
  performer_id:string|null;status:string;service:string};
type Account={roles:string[];owner_id:string|null};
export interface CustomerPartsGenerations {
  /** Irreversible order/customer/vehicle authority epoch; a separate assignment
   * epoch changes on every loss/replacement of performer authority, even ABA.
   * Must share locks with ALL writers, not infer epochs from current IDs. */
  current(q:Queryable,binding:PartBinding,performerId:string|null):Promise<{
    binding:PartBinding;scopeEpoch:string;assignment:Assignment|null
  }|null>;
}
export interface CustomerPartsPhotoAuthority {
  /** Canonical uploader, attachment scope and current read/write entitlement. */
  check:CustomerPartsAuthority['photos'];
}
const repairServices=new Set(['electric','diag','air','autonomy','tyre','hydraulics','ecu']);
const open=new Set(['searching','accepted','en_route','arrived','working']);
const assigned=new Set(['accepted','en_route','arrived','working']);
const only=(a:Account,r:string)=>Array.isArray(a.roles)&&a.roles.length===1&&a.roles[0]===r;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
async function session(q:Queryable,a:PartsActor){
  return q.one<Account>(`select u.roles,u.owner_id from users u join sessions s on s.user_id=u.id
    where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
    and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null for share of u,s`,[a.userId,a.sessionHash]);
}
async function client(q:Queryable,clientId:string){
  return q.one<Account>(`select roles,owner_id from users where id=$1 and status='active'
    and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[clientId]);
}
/** Conservative pilot: only active roadside repairs, explicit current owner,
 * original driver still assigned to the exact vehicle, or assigned master.
 * No general admin, candidate, fleet-wide driver, tow, consultation or STO booking ACL. */
export function createCustomerPartsAuthority(g:CustomerPartsGenerations,photo:CustomerPartsPhotoAuthority):CustomerPartsAuthority{
  if(typeof g?.current!=='function'||typeof photo?.check!=='function')throw Error('canonical parts providers required');
  return {
    photos(q,a,p,ids,op){return photo.check(q,a,p,ids,op);},
    async authorize(q,a,orderId):Promise<PartsProof|null>{
      if(!uuid.test(a.userId)||!uuid.test(orderId)||!/^[a-f0-9]{64}$/.test(a.sessionHash))return null;
      const o=await q.one<LockedOrder>(`select id as order_id,client_id,created_by,vehicle_id,performer_id,status,service
        from orders where id=$1 for share`,[orderId]);
      if(!o||o.order_id!==orderId||!open.has(o.status)||!repairServices.has(o.service))return null;
      const owner=await client(q,o.client_id);
      if(!owner||!only(owner,'client')||owner.owner_id!==null)return null;
      let driverId:string|null=null;
      if(o.vehicle_id!==null){
        const vehicle=await q.one<{driver_id:string|null}>(`select driver_id from vehicles where id=$1 and owner_id=$2 for share`,[o.vehicle_id,o.client_id]);
        if(!vehicle)return null;
        driverId=vehicle.driver_id;
      }
      const live=await session(q,a);
      if(!live)return null;
      let role:PartsProof['role'];
      if(a.userId===o.client_id&&only(live,'client')&&live.owner_id===null)role='client';
      else if(a.userId===o.created_by&&a.userId===driverId&&only(live,'driver')&&live.owner_id===o.client_id)role='driver';
      else if(a.userId===o.performer_id&&assigned.has(o.status)&&only(live,'master')&&live.owner_id===null)role='performer';
      else return null;
      const binding:PartBinding={orderId:o.order_id,clientId:o.client_id,vehicleId:o.vehicle_id};
      const current=await g.current(q,binding,o.performer_id);
      if(!current||current.binding.orderId!==binding.orderId||current.binding.clientId!==binding.clientId||
        current.binding.vehicleId!==binding.vehicleId||!uuid.test(current.scopeEpoch))return null;
      const assignment=current.assignment;
      if(o.performer_id===null?assignment!==null:(!assignment||assignment.performerId!==o.performer_id||!uuid.test(assignment.epoch)))return null;
      const last=await session(q,a);
      if(!last||!only(last,role==='performer'?'master':role)||last.owner_id!==live.owner_id)return null;
      return {binding,scopeEpoch:current.scopeEpoch,actorId:a.userId,role,assignment,
        canReplace:role!=='performer',canReview:role==='performer'};
    }
  };
}
