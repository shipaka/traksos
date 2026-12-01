import type {Db,Queryable} from '../db/index.ts';
import type {LeaseCalendarSession,LeaseCalendarScope} from './fleetLeaseCalendar.ts';
import type {LeaseRevisionIntent} from '../http/fleetLeaseContractRoutes.ts';
import {fleetLeaseRootOwnerPreflight,fleetLeaseOwnerMembership} from './fleetLeaseOrganizationBoundary.ts';
import {bindFleetLeasePublishedGrant,type LeasePublication} from './fleetLeaseContractPublication.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest,readFleetLeaseContractRows,
  type LeaseSnapshotGrant} from './fleetLeaseContractSnapshot.ts';
import {projectLeaseContractEvidence,type LeaseContractEvidence} from '../domain/fleetLeaseContractEvidence.ts';

type Binding={intent_id:string;request_id:string;actor_id:string;session_binding:string;
  approval_id:string;expected_revision:number;row_digest:string;live:boolean};
export type LeaseReceiptBinding=Readonly<Binding>;
export interface LeaseReceiptPolicy {
  // Independent historical receipt disclosure permission, not an append grant.
  // Must independently validate original binding/approval, current actor,
  // membership, legal parties, epochs, sandbox and any document revocation.
  // Expiry or renewed session may be allowed only by this explicit policy.
  select(q:Queryable,c:LeaseCalendarSession,binding:LeaseReceiptBinding):Promise<Omit<LeaseSnapshotGrant,'manifestDigest'>|null>;
  allowPublication(q:Queryable,c:LeaseCalendarSession,binding:LeaseReceiptBinding,
    publication:Readonly<LeasePublication>):Promise<boolean>;
  allowReceipt(q:Queryable,c:LeaseCalendarSession,binding:LeaseReceiptBinding,
    scope:LeaseCalendarScope,row:Readonly<LeaseContractEvidence>):Promise<boolean>;
}
export type LeaseReceiptResult={status:'confirmed';request_id:string;revision:number}|{status:'unavailable'};
const hidden=():LeaseReceiptResult=>({status:'unavailable'});
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
function valid(c:LeaseCalendarSession,i:LeaseRevisionIntent):boolean{
  return !!c&&uuid(c.actorId)&&hash(c.sessionHash)&&!!i&&uuid(i.intentId)&&uuid(i.requestId)&&
    Number.isInteger(i.expectedRevision)&&i.expectedRevision>=0&&i.expectedRevision<2147483647;
}
async function inspect(q:Queryable,c:LeaseCalendarSession,i:LeaseRevisionIntent,policy:LeaseReceiptPolicy){
  if(!await fleetLeaseRootOwnerPreflight(q,c))return null;
  const bindings=await q.query<Binding>(
    "select intent_id::text,request_id::text,actor_id::text,session_binding,approval_id,expected_revision,row_digest,"+
    "(expires_at>clock_timestamp()) as live from fleet_lease_contract_intents "+
    "where actor_id=$1::uuid and request_id=$2::uuid and intent_id=$3::uuid limit 2",
    [c.actorId,i.requestId,i.intentId]);
  if(!Array.isArray(bindings)||bindings.length!==1)return null;
  const b=Object.freeze({...bindings[0]!});
  if(b.actor_id!==c.actorId||b.request_id!==i.requestId||b.intent_id!==i.intentId||
    b.expected_revision!==i.expectedRevision||!hash(b.session_binding)||!id(b.approval_id)||
    !hash(b.row_digest)||typeof b.live!=='boolean')return null;
  const selected=await policy.select(q,c,b);
  if(!selected||!selected.scope||!uuid(selected.scope.organizationId)||
    !id(selected.scope.authorityEpoch)||!id(selected.scope.snapshotRevision)||
    !Array.isArray(selected.vehicles)||selected.vehicles.length>5000)return null;
  const scope=Object.freeze({...selected.scope});
  const membership=await fleetLeaseOwnerMembership(q,scope.organizationId,c.actorId,false);
  if(!membership)return null;
  const members=new Map<string,string>();
  for(const v of selected.vehicles){
    if(!v||!uuid(v.vehicleId)||!id(v.vehicleEpoch)||members.has(v.vehicleId))return null;
    members.set(v.vehicleId,v.vehicleEpoch);
  }
  const vehicles=Array.from(members,([vehicleId,vehicleEpoch])=>({vehicleId,vehicleEpoch}));
  const bound=await bindFleetLeasePublishedGrant(q,{scope,vehicles},
    (tx,p)=>policy.allowPublication(tx,c,b,p));
  if(!bound)return null;
  const receipts=await q.query<{actor_id:string;contract_id:string;revision:number}>(
    "select actor_id::text,contract_id,revision from fleet_lease_contract_revisions "+
    "where organization_id=$1 and authority_epoch=$2 and request_id=$3::uuid limit 2",
    [scope.organizationId,scope.authorityEpoch,i.requestId]);
  if(!Array.isArray(receipts)||receipts.length!==1)return null;
  const receipt=receipts[0]!;
  if(receipt.actor_id!==c.actorId||!id(receipt.contract_id)||receipt.revision!==i.expectedRevision+1)return null;
  const rows=await readFleetLeaseContractRows(q,scope);
  if(!Array.isArray(rows)||rows.length>5000||
    projectLeaseContractEvidence({organizationId:scope.organizationId,authorityEpoch:scope.authorityEpoch,
      coverage:'complete',currentVehicles:members,rows},()=>true).status!=='complete'||
    leaseContractManifestDigest(scope,vehicles,rows)!==bound.manifestDigest)return null;
  const row=rows.find(x=>x.contractId===receipt.contract_id&&x.revision===receipt.revision);
  if(!row||leaseContractRevisionDigest(row)!==b.row_digest)return null;
  // Ownership is an extra restriction, not legal-party evidence.
  const owned=await q.query<{vehicle_id:string}>(
    "select id::text as vehicle_id from vehicles where id=$1::uuid and owner_id=$2::uuid limit 2",
    [row.vehicleId,c.actorId]);
  if(!Array.isArray(owned)||owned.length!==1||owned[0]?.vehicle_id!==row.vehicleId)return null;
  if(await policy.allowReceipt(q,c,b,scope,Object.freeze({...row}))!==true||
    !await fleetLeaseRootOwnerPreflight(q,c)||
    await fleetLeaseOwnerMembership(q,scope.organizationId,c.actorId,false)!==membership)return null;
  // Compare exact internal proof across fresh snapshots, not public data.
  return {fingerprint:JSON.stringify([b.intent_id,b.request_id,b.actor_id,b.session_binding,b.approval_id,
    b.expected_revision,b.row_digest,b.live,scope.organizationId,scope.authorityEpoch,scope.snapshotRevision,
    membership,bound.manifestDigest,receipt.contract_id,receipt.revision]),revision:receipt.revision};
}
/** No writes, replay or new receipt registry. Missing/denied/changed all mean
 * unavailable, never evidence of noncommit. Independent policy must verify
 * exact document/evidence disclosure; the structural projection is not proof.
 */
export async function readFleetLeaseContractReceipt(db:Db,c:LeaseCalendarSession,i:LeaseRevisionIntent,
  policy:LeaseReceiptPolicy):Promise<LeaseReceiptResult>{
  if(db.driver!=='pg'||!valid(c,i))return hidden();
  const caller=Object.freeze({...c}),intent=Object.freeze({...i});
  try{
    const read=()=>db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      return inspect(q,caller,intent,policy);
    });
    const first=await read();
    if(!first)return hidden();
    const second=await read();
    if(!second||second.fingerprint!==first.fingerprint)return hidden();
    return {status:'confirmed',request_id:intent.requestId,revision:second.revision};
  }catch{return hidden();}
}
