import type {Queryable} from '../db/index.ts';
import type {LeaseCalendarScope,LeaseCalendarSession} from './fleetLeaseCalendar.ts';
import type {LeaseAppendAuthority} from './fleetLeaseContractAppend.ts';
import type {LeaseSnapshotGrant} from './fleetLeaseContractSnapshot.ts';

type Namespace=Pick<LeaseCalendarScope,'organizationId'|'authorityEpoch'>;
export type LeasePublication={scope:LeaseCalendarScope;generation:number;manifestDigest:string;approvalId:string};
type PublicationRow={snapshot_revision:string;generation:number;manifest_digest:string;approval_id:string};
export type LeasePublicationChange={previous:LeasePublication;next:LeasePublication};
type ProposedPublication=Omit<LeasePublication,'approvalId'>;
export interface LeasePublicationPolicy {
  // Must independently validate the exact old and new manifest, current write
  // authority and document evidence under the SAME canonical locks as C.
  // The returned opaque approval ID must identify a durable exact approval;
  // never create a new approval simply from the caller's supplied hash.
  approveLocked(q:Queryable,caller:LeaseCalendarSession,previous:Readonly<LeasePublication>,
    next:Readonly<ProposedPublication>):Promise<string|null>;
  // Recheck the exact approval and current write scope before insertion.
  stillApprovedLocked(q:Queryable,caller:LeaseCalendarSession,
    change:Readonly<LeasePublicationChange>):Promise<boolean>;
}
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const validNamespace=(s:Namespace)=>!!s&&id(s.organizationId)&&id(s.authorityEpoch);
const validScope=(s:LeaseCalendarScope)=>validNamespace(s)&&id(s.snapshotRevision);
const validCaller=(c:LeaseCalendarSession)=>!!c&&uuid(c.actorId)&&hash(c.sessionHash);
const equalScope=(a:LeaseCalendarScope,b:LeaseCalendarScope)=>a.organizationId===b.organizationId&&
  a.authorityEpoch===b.authorityEpoch&&a.snapshotRevision===b.snapshotRevision;
const MAX_GENERATION=2147483647;
function decode(ns:Namespace,r:PublicationRow):LeasePublication|null{
  if(!r||!id(r.snapshot_revision)||!Number.isInteger(r.generation)||r.generation<1||
    r.generation>MAX_GENERATION||!hash(r.manifest_digest)||!id(r.approval_id))return null;
  return {scope:{organizationId:ns.organizationId,authorityEpoch:ns.authorityEpoch,
    snapshotRevision:r.snapshot_revision},generation:r.generation,manifestDigest:r.manifest_digest,
    approvalId:r.approval_id};
}
function freeze(p:LeasePublication):Readonly<LeasePublication>{
  return Object.freeze({...p,scope:Object.freeze({...p.scope})});
}

/** Internal metadata read, NOT authorization. The caller must establish the
 * canonical namespace and permission before calling in the existing PG tx.
 * No bootstrap or fallback to an older generation when latest is malformed.
 */
export async function readFleetLeasePublication(q:Queryable,ns:Namespace):Promise<LeasePublication|null>{
  if(!validNamespace(ns))return null;
  const exact={organizationId:ns.organizationId,authorityEpoch:ns.authorityEpoch};
  const rows=await q.query<PublicationRow>(
    "select snapshot_revision,generation,manifest_digest,approval_id "+
    "from fleet_lease_contract_publications where organization_id=$1 and authority_epoch=$2 "+
    "order by generation desc limit 1",[exact.organizationId,exact.authorityEpoch]);
  return Array.isArray(rows)&&rows.length===1?decode(exact,rows[0]!):null;
}

/** Compose B grant from independently authorized exact live scope and approved
 * publication. Caller must obtain and authorize the vehicle list in same tx.
 * No selection of scope based on caller-supplied org or a published row.
 */
export async function bindFleetLeasePublishedGrant(q:Queryable,
  authorized:Omit<LeaseSnapshotGrant,'manifestDigest'>,
  allow:(q:Queryable,publication:Readonly<LeasePublication>)=>Promise<boolean>):Promise<LeaseSnapshotGrant|null>{
  if(!authorized||!validScope(authorized.scope)||!Array.isArray(authorized.vehicles)||
    authorized.vehicles.length>5000||typeof allow!=='function')return null;
  const scope={...authorized.scope};
  const vehicles=authorized.vehicles.map(v=>({...v}));
  const seen=new Set<string>();
  for(const v of vehicles){
    if(!uuid(v.vehicleId)||!id(v.vehicleEpoch)||seen.has(v.vehicleId))return null;
    seen.add(v.vehicleId);
  }
  const current=await readFleetLeasePublication(q,scope);
  if(!current||!equalScope(scope,current.scope)||await allow(q,freeze(current))!==true)return null;
  return {scope,vehicles,manifestDigest:current.manifestDigest};
}

/** C-compatible publisher; call ONLY inside the already locked PG transaction.
 * false or any thrown error MUST cause the caller to roll back the revision
 * append and publication together. No catching SQL errors here; no autocommit.
 */
export function createFleetLeasePublicationWriter(policy:LeasePublicationPolicy):LeaseAppendAuthority['publish']{
  return async(q,caller,previous,next,manifestDigest)=>{
    if(!validCaller(caller)||!validScope(previous)||!validScope(next)||!hash(manifestDigest)||
      previous.organizationId!==next.organizationId||previous.authorityEpoch!==next.authorityEpoch||
      previous.snapshotRevision===next.snapshotRevision)return false;
    const identity=Object.freeze({...caller});
    const oldScope={...previous},nextScope={...next};
    const current=await readFleetLeasePublication(q,oldScope);
    if(!current||!equalScope(current.scope,oldScope)||current.generation>=MAX_GENERATION)return false;
    const proposal=Object.freeze({scope:Object.freeze(nextScope),generation:current.generation+1,manifestDigest});
    const approvalId=await policy.approveLocked(q,identity,freeze(current),proposal);
    if(!id(approvalId))return false;
    const approved:LeasePublication={...proposal,approvalId};
    const change=Object.freeze({previous:freeze(current),next:freeze(approved)});
    if(await policy.stillApprovedLocked(q,identity,change)!==true)return false;
    // Exact predecessor and digest compare-and-set. Unique generation, successor,
    // revision ID and approval ID prohibit forks and reuse even on a race.
    const rows=await q.query<PublicationRow>(
      "insert into fleet_lease_contract_publications (organization_id,authority_epoch,snapshot_revision,"+
      "generation,manifest_digest,approval_id,previous_revision,previous_generation,actor_id) "+
      "select p.organization_id,p.authority_epoch,$3,p.generation+1,$4,$5,p.snapshot_revision,p.generation,$6::uuid "+
      "from fleet_lease_contract_publications p where p.organization_id=$1 and p.authority_epoch=$2 "+
      "and p.snapshot_revision=$7 and p.generation=$8 and p.manifest_digest=$9 and p.approval_id=$10 "+
      "and not exists (select 1 from fleet_lease_contract_publications n where n.organization_id=p.organization_id "+
      "and n.authority_epoch=p.authority_epoch and n.generation>p.generation) "+
      "on conflict do nothing returning snapshot_revision,generation,manifest_digest,approval_id",
      [oldScope.organizationId,oldScope.authorityEpoch,nextScope.snapshotRevision,manifestDigest,approvalId,
        identity.actorId,oldScope.snapshotRevision,current.generation,current.manifestDigest,current.approvalId]);
    if(!Array.isArray(rows)||rows.length!==1)return false;
    const saved=decode(nextScope,rows[0]!);
    return !!saved&&equalScope(saved.scope,nextScope)&&saved.generation===approved.generation&&
      saved.manifestDigest===manifestDigest&&saved.approvalId===approvalId;
    // C MUST perform its independent final current scope check before commit.
  };
}
