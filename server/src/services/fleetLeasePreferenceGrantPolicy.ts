import type {Queryable} from '../db/index.ts';
import type {LeaseCalendarSession} from './fleetLeaseCalendar.ts';
import type {LeasePreferenceOwnerGrant,LeasePreferenceOwnerPolicy,LeasePreferenceOrganizationBoundary} from './fleetLeasePreferenceOwnerAuthority.ts';

type Vehicle={vehicleId:string;vehicleEpoch:string};
export type LeasePreferenceApproval=Readonly<LeasePreferenceOwnerGrant & {
  membershipId:string;approvalEvidenceId:string;
}>;
export interface LeasePreferenceApprovalVerifier{
  // Called after organization, grant, vehicle, account/session and membership
  // locks. Independently validate the current legal approval, exact membership,
  // irreversible epochs and COMPLETE current vehicle manifest. No HTTP or I/O
  // outside this transaction; do not acquire locks in reverse order.
  current(q:Queryable,c:LeaseCalendarSession,approval:LeasePreferenceApproval):Promise<boolean>;
}
type Row={organization_id:string;recipient_id:string;authority_epoch:string;grant_revision:string;
  membership_id:string;approval_evidence_id:string;vehicle_manifest:unknown};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const valid=(c:LeaseCalendarSession)=>!!c&&uuid(c.actorId)&&typeof c.sessionHash==='string'&&/^[0-9a-f]{64}$/.test(c.sessionHash);
const columns='organization_id::text,recipient_id::text,authority_epoch::text,grant_revision::text,membership_id::text,approval_evidence_id,vehicle_manifest';
function manifest(raw:unknown):readonly Readonly<Vehicle>[]|null{
  if(!Array.isArray(raw)||raw.length>5000)return null;
  const seen=new Set<string>(),out:Readonly<Vehicle>[]=[];
  for(const v of raw){
    if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==2||
      !Object.prototype.hasOwnProperty.call(v,'vehicleId')||!Object.prototype.hasOwnProperty.call(v,'vehicleEpoch')||
      !uuid(v.vehicleId)||!id(v.vehicleEpoch)||seen.has(v.vehicleId))return null;
    seen.add(v.vehicleId);out.push(Object.freeze({vehicleId:v.vehicleId,vehicleEpoch:v.vehicleEpoch}));
  }
  out.sort((a,b)=>a.vehicleId<b.vehicleId?-1:a.vehicleId>b.vehicleId?1:0);
  return Object.freeze(out);
}
function decode(raw:Row|undefined,c:Pick<LeaseCalendarSession,'actorId'>,org:string):LeasePreferenceApproval|null{
  if(!raw||raw.organization_id!==org||raw.recipient_id!==c.actorId||
    !uuid(raw.authority_epoch)||!uuid(raw.grant_revision)||!uuid(raw.membership_id)||!id(raw.approval_evidence_id))return null;
  const vehicles=manifest(raw.vehicle_manifest);
  if(!vehicles)return null;
  return Object.freeze({organizationId:org,recipientId:c.actorId,authorityEpoch:raw.authority_epoch,
    grantRevision:raw.grant_revision,membershipId:raw.membership_id,approvalEvidenceId:raw.approval_evidence_id,vehicles});
}
async function load(q:Queryable,c:LeaseCalendarSession,org:string,lock:boolean){
  const rows=await q.query<Row>('select '+columns+' from fleet_lease_preference_grants '+
    'where recipient_id=$1::uuid and organization_id=$2::uuid and revoked_at is null limit 2'+(lock?' for update':''),
    [c.actorId,org]);
  return Array.isArray(rows)&&rows.length===1?decode(rows[0],c,org):null;
}
function equal(a:LeasePreferenceApproval,b:LeasePreferenceApproval){
  return a.organizationId===b.organizationId&&a.recipientId===b.recipientId&&a.authorityEpoch===b.authorityEpoch&&
    a.grantRevision===b.grantRevision&&a.membershipId===b.membershipId&&a.approvalEvidenceId===b.approvalEvidenceId&&
    JSON.stringify(a.vehicles)===JSON.stringify(b.vehicles);
}
function grantMatches(a:LeasePreferenceApproval,g:Readonly<LeasePreferenceOwnerGrant>){
  return !!g&&a.organizationId===g.organizationId&&a.recipientId===g.recipientId&&a.authorityEpoch===g.authorityEpoch&&
    a.grantRevision===g.grantRevision&&JSON.stringify(a.vehicles)===JSON.stringify(g.vehicles);
}
type Locked={caller:LeaseCalendarSession;approval:LeasePreferenceApproval};
/** Read-only provider for the explicitly approved grant ledger candidate.
 * Must run through the T authority; no direct permission implied by lockScope.
 * No owner_id inference, implicit approval, grant creation or reactivation. */
export function createFleetLeasePreferenceGrantPolicy(boundary:Pick<LeasePreferenceOrganizationBoundary,'membership'>,
  verifier:LeasePreferenceApprovalVerifier,allow:()=>boolean):LeasePreferenceOwnerPolicy{
  if(typeof boundary?.membership!=='function'||typeof verifier?.current!=='function'||typeof allow!=='function')throw Error('lease preference grant policy dependencies');
  const held=new WeakMap<Queryable,Locked>();
  const gate=()=>allow()===true;
  return {
    async selectOrganization(q,c){
      held.delete(q);
      if(!valid(c)||!gate())return null;
      const rows=await q.query<{organization_id:string}>(
        'select organization_id::text from fleet_lease_preference_grants where recipient_id=$1::uuid and revoked_at is null limit 2',[c.actorId]);
      return Array.isArray(rows)&&rows.length===1&&uuid(rows[0]?.organization_id)&&gate()?rows[0]!.organization_id:null;
    },
    async lockScope(q,c,org){
      held.delete(q);
      if(!valid(c)||!uuid(org)||!gate())return null;
      const a=await load(q,c,org,true);
      if(!a||!gate())return null;
      held.set(q,{caller:Object.freeze({...c}),approval:a});
      return {organizationId:a.organizationId,recipientId:a.recipientId,authorityEpoch:a.authorityEpoch,
        grantRevision:a.grantRevision,vehicles:a.vehicles};
    },
    async stillAuthorized(q,c,g){
      const h=held.get(q);
      if(!h||!valid(c)||h.caller.actorId!==c.actorId||h.caller.sessionHash!==c.sessionHash||
        !grantMatches(h.approval,g)||!gate())return false;
      const a=await load(q,c,h.approval.organizationId,false);
      if(!a||!equal(a,h.approval)||!gate())return false;
      // The exact approved membership must still be the sole live owner
      // membership. T already holds its canonical shared lock.
      if(await boundary.membership(q,a.organizationId,c.actorId,true)!==a.membershipId||!gate())return false;
      if(await verifier.current(q,h.caller,a)!==true||!gate())return false;
      const final=await load(q,c,a.organizationId,false);
      return !!final&&equal(final,a)&&gate();
    }
  };
}

// Shared immutable ledger codec for the internal lifecycle writer.
export {columns as leasePreferenceApprovalColumns,decode as decodeLeasePreferenceApproval,equal as equalLeasePreferenceApproval};
export type {Row as LeasePreferenceApprovalRow};
