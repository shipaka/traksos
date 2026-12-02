import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import type { ContactLifecycleAuthority, ContactActor, OrderContactCommand } from './orderContactLifecycle.ts';
import type { ContactReadAuthority } from './orderContactReadGate.ts';
import type { ContactDriverViewAuthority } from './orderContactDriverView.ts';
import type { ContactPurpose, OrderContactScope } from '../domain/orderContactPurpose.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const epoch=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
type LockedOrder={order_id:string;client_id:string;vehicle_id:string;driver_id:string|null;
  status:string;service:string;owner_roles:string[];owner_parent:string|null};
export interface ContactEpochAuthority {
  /**
   * Must be a durable, irreversible canonical generation, NOT a hash of
   * current IDs, timestamps supplied by clients, or a reconstructed epoch.
   * Invalidate on ownership, driver/membership, account/role or order-scope
   * revocation, including A->B->A; hold common authority locks through commit.
   * Return null until the canonical provider and all invalidators are ready.
   */
  current(q:Queryable,locked:{orderId:string;clientId:string;vehicleId:string;driverId:string|null}):
    Promise<{orderId:string;clientId:string;vehicleId:string;driverId:string|null;scopeEpoch:string}|null>;
}
const onlyRole=(r:string[],role:string)=>Array.isArray(r)&&r.length===1&&r[0]===role;
const validActor=(a:ContactActor)=>id.safeParse(a?.userId).success&&/^[a-f0-9]{64}$/.test(a.sessionHash);
const eligibleArrival=(o:LockedOrder)=>['accepted','en_route'].includes(o.status)&&
  ['electric','diag','air','autonomy','tyre','hydraulics','tow'].includes(o.service);
async function session(q:Queryable,a:ContactActor){
  return q.one<{roles:string[];owner_id:string|null}>(`select u.roles,u.owner_id from users u
    join sessions s on s.user_id=u.id where u.id=$1 and s.token_hash=$2
      and s.expires_at>clock_timestamp() and u.status='active'
      and u.deleted_at is null and u.delete_requested_at is null
      and u.admin_preview_until is null for share of u,s`,[a.userId,a.sessionHash]);
}
async function lockedOrder(q:Queryable,orderId:string){
  return q.one<LockedOrder>(`select o.id as order_id,o.client_id,o.vehicle_id,o.status,o.service,
    v.driver_id,u.roles as owner_roles,u.owner_id as owner_parent
    from orders o join vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
    join users u on u.id=o.client_id where o.id=$1 and u.status='active'
    and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null
    for share of o,v,u`,[orderId]);
}
async function activeDriver(q:Queryable,o:LockedOrder):Promise<boolean>{
  if(!id.safeParse(o.driver_id).success||o.driver_id===o.client_id)return false;
  const d=await q.one<{roles:string[];owner_id:string|null}>(`select roles,owner_id from users
    where id=$1 and status='active' and deleted_at is null and delete_requested_at is null
    and admin_preview_until is null for share`,[o.driver_id]);
  return !!d&&onlyRole(d.roles,'driver')&&d.owner_id===o.client_id;
}
/** Candidate adapter for the existing fleet driver only. Do not mount until
 * the canonical epoch and shared transaction lock ordering are integrated.
 * Mechanics, payers, staff preview, and performer-initiated calls are denied.
 */
export function createOrderContactDriverAuthority(generations:ContactEpochAuthority):{
  lifecycle:ContactLifecycleAuthority;read:ContactReadAuthority;view:ContactDriverViewAuthority;
}{
  if(typeof generations?.current!=='function')throw Error('canonical contact generation required');
  async function scope(q:Queryable,o:LockedOrder):Promise<OrderContactScope|null>{
    const locked={orderId:o.order_id,clientId:o.client_id,vehicleId:o.vehicle_id,driverId:o.driver_id};
    const g=await generations.current(q,locked);
    if(!g||g.orderId!==locked.orderId||g.clientId!==locked.clientId||g.vehicleId!==locked.vehicleId||
       g.driverId!==locked.driverId||!epoch.safeParse(g.scopeEpoch).success)return null;
    return {orderId:g.orderId,clientId:g.clientId,vehicleId:g.vehicleId,scopeEpoch:g.scopeEpoch};
  }
  async function base(q:Queryable,a:ContactActor,orderId:string){
    if(!validActor(a)||!id.safeParse(orderId).success)return null;
    const o=await lockedOrder(q,orderId);
    if(!o||o.order_id!==orderId||!id.safeParse(o.client_id).success||!id.safeParse(o.vehicle_id).success||
       o.owner_parent!==null||!onlyRole(o.owner_roles,'client'))return null;
    const live=await session(q,a);
    if(!live||(!onlyRole(live.roles,'client')&&!onlyRole(live.roles,'driver')))return null;
    const s=await scope(q,o);
    return s?{o,live,s}:null;
  }
  const lifecycle:ContactLifecycleAuthority={
    async authorize(q,a,c:OrderContactCommand){
      if(c.role!=='driver'||!id.safeParse(c.contactId).success)return null;
      const b=await base(q,a,c.orderId);
      if(!b||b.s.scopeEpoch!==c.scopeEpoch||c.contactId===b.s.clientId)return null;
      const owner=a.userId===b.s.clientId&&onlyRole(b.live.roles,'client')&&b.live.owner_id===null;
      const target=a.userId===c.contactId&&onlyRole(b.live.roles,'driver');
      if(c.action==='propose'?!owner:c.action==='accept'?!target:!owner&&!target)return null;
      if(c.action!=='revoke'){
        if(!eligibleArrival(b.o)||b.o.driver_id!==c.contactId||!await activeDriver(q,b.o))return null;
      }
      // Revoke is withdrawal, not authorization to receive data. The event
      // store checks the exact historical assignment and current epoch.
      const last=await session(q,a);
      if(!last||!onlyRole(last.roles,owner?'client':'driver')||
         (owner&&last.owner_id!==null)||(c.action==='accept'&&last.owner_id!==b.s.clientId))return null;
      return {actorId:a.userId,allowed:true,scope:b.s};
    },
  };
  const read:ContactReadAuthority={
    async authorize(q,a,orderId,purpose:ContactPurpose,checkedAt){
      if(purpose!=='arrival'||!Number.isSafeInteger(checkedAt)||checkedAt<0)return null;
      const b=await base(q,a,orderId);
      if(!b||a.userId!==b.s.clientId||!onlyRole(b.live.roles,'client')||b.live.owner_id!==null||
         !eligibleArrival(b.o)||!await activeDriver(q,b.o)||!b.o.driver_id)return null;
      const last=await session(q,a);
      if(!last||!onlyRole(last.roles,'client')||last.owner_id!==null)return null;
      return {actorId:a.userId,allowed:true,authority:{...b.s,current:true,complete:true,activeOrder:true,
        checkedAt,eligible:[{contactId:b.o.driver_id,role:'driver'}]}};
    },
  };
  const view:ContactDriverViewAuthority={
    async authorize(q,a,orderId){
      const b=await base(q,a,orderId);
      if(!b||!eligibleArrival(b.o)||!b.o.driver_id||!await activeDriver(q,b.o))return null;
      const owner=a.userId===b.s.clientId&&onlyRole(b.live.roles,'client')&&b.live.owner_id===null;
      const driver=a.userId===b.o.driver_id&&onlyRole(b.live.roles,'driver')&&b.live.owner_id===b.s.clientId;
      if(!owner&&!driver)return null;
      const last=await session(q,a);
      if(!last||!onlyRole(last.roles,owner?'client':'driver')||
         last.owner_id!==(owner?null:b.s.clientId))return null;
      return {actorId:a.userId,scope:b.s,driverId:b.o.driver_id,viewer:owner?'owner':'driver'};
    },
  };
  return {lifecycle,read,view};
}
