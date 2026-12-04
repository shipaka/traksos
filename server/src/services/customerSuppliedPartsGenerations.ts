import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import type {PartBinding} from '../domain/customerSuppliedParts.ts';
import type {CustomerPartsGenerations} from './customerSuppliedPartsAuthority.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const valid=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v);
const repairs=new Set(['electric','diag','air','autonomy','tyre','hydraulics','ecu']);
const open=new Set(['searching','accepted','en_route','arrived','working']);
const assigned=new Set(['accepted','en_route','arrived','working']);
type OrderRow={id:string;client_id:string;created_by:string;vehicle_id:string|null;performer_id:string|null;
  service:string;status:string;garage_trailer_id:string|null;trailer_snapshot:unknown;scope_nonce:string;assignment_nonce:string};
type AccountRow={id:string;roles:string[];owner_id:string|null;nonce:string};
type VehicleRow={id:string;owner_id:string;driver_id:string|null;trailer_plate:string|null;nonce:string};
type ProfileRow={user_id:string;kind:string;verification:string;nonce:string};
/** Versioned, domain-separated projection of persisted random generations.
 * A UUID-shaped digest is a concurrency fence, never a bearer or ACL proof.
 * No hashing of mutable identifiers alone; each nonce rotates in the writer's
 * transaction. Truncation to 122 bits has a nonzero collision probability. */
export function customerPartsEpoch(domain:'scope'|'assignment',values:readonly (string|null)[]):string{
  if(!values.length||values.some(v=>v!==null&&!valid(v)))throw Error('invalid parts generation input');
  const bytes=createHash('sha256').update(JSON.stringify(['traksos/customer-parts/v1',domain,...values])).digest().subarray(0,16);
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  const h=bytes.toString('hex');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
const only=(u:AccountRow,r:string)=>Array.isArray(u.roles)&&u.roles.length===1&&u.roles[0]===r;
async function account(q:Queryable,id:string){
  return q.one<AccountRow>(`select id,roles,owner_id,customer_parts_authority_nonce as nonce
    from users where id=$1 and status='active' and deleted_at is null
      and delete_requested_at is null and admin_preview_until is null for share`,[id]);
}
/** Real query adapter for the candidate nonce schema. Caller holds the
 * surrounding transaction; all selected canonical rows stay locked to commit.
 * Do NOT use before all candidate triggers and privileges are reviewed. */
export class PgCustomerPartsGenerations implements CustomerPartsGenerations {
  async current(q:Queryable,binding:PartBinding,performerId:string|null){
    if(!valid(binding.orderId)||!valid(binding.clientId)||(binding.vehicleId!==null&&!valid(binding.vehicleId))||
       (performerId!==null&&!valid(performerId)))return null;
    const o=await q.one<OrderRow>(`select id,client_id,created_by,vehicle_id,performer_id,service,status,garage_trailer_id,trailer_snapshot,
      customer_parts_scope_nonce as scope_nonce,customer_parts_assignment_nonce as assignment_nonce
      from orders where id=$1 for share`,[binding.orderId]);
    if(!o||o.id!==binding.orderId||o.client_id!==binding.clientId||o.vehicle_id!==binding.vehicleId||o.performer_id!==performerId||
      !valid(o.created_by)||!valid(o.scope_nonce)||!valid(o.assignment_nonce)||!open.has(o.status)||!repairs.has(o.service)||
      o.garage_trailer_id!==null||o.trailer_snapshot!==null)return null;
    // Lock account rows in stable ID order within this adapter. The caller's
    // earlier locks and other writers still require a cross-module lock review.
    const accounts=new Map<string,AccountRow>();
    for(const id of [...new Set([o.client_id,o.created_by,...(performerId?[performerId]:[])])].sort()){
      const a=await account(q,id);
      if(!a||a.id!==id||!valid(a.nonce))return null;
      accounts.set(id,a);
    }
    const owner=accounts.get(o.client_id)!;
    const creator=accounts.get(o.created_by)!;
    if(!only(owner,'client')||owner.owner_id!==null)return null;
    // Conservatively require a still-active original driver; no automatic
    // historical disclosure after a transfer. Owner-only access can be designed later.
    if(creator.id!==owner.id&&(!only(creator,'driver')||creator.owner_id!==owner.id))return null;
    let vehicleNonce:string|null=null;
    if(o.vehicle_id!==null){
      const v=await q.one<VehicleRow>(`select id,owner_id,driver_id,trailer_plate,customer_parts_authority_nonce as nonce
        from vehicles where id=$1 for share`,[o.vehicle_id]);
      if(!v||v.id!==o.vehicle_id||v.owner_id!==o.client_id||!valid(v.nonce)||
        (creator.id!==owner.id&&v.driver_id!==creator.id)||v.trailer_plate!==null)return null;
      vehicleNonce=v.nonce;
    }else if(creator.id!==owner.id)return null;
    const scopeEpoch=customerPartsEpoch('scope',[o.id,o.scope_nonce,owner.id,owner.nonce,creator.id,creator.nonce,o.vehicle_id,vehicleNonce]);
    if(performerId===null)return {binding:{...binding},scopeEpoch,assignment:null};
    const master=accounts.get(performerId)!;
    if(!assigned.has(o.status)||!only(master,'master')||master.owner_id!==null||master.id===owner.id||master.id===creator.id)return null;
    const profile=await q.one<ProfileRow>(`select user_id,kind,verification,customer_parts_authority_nonce as nonce
      from performer_profiles where user_id=$1 for share`,[performerId]);
    if(!profile||profile.user_id!==performerId||profile.kind!=='master'||profile.verification!=='approved'||!valid(profile.nonce))return null;
    const epoch=customerPartsEpoch('assignment',[scopeEpoch,o.assignment_nonce,master.id,master.nonce,profile.nonce]);
    return {binding:{...binding},scopeEpoch,assignment:{performerId,epoch}};
  }
}
