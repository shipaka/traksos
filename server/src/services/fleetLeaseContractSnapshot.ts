import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import {projectLeaseContractEvidence,type LeaseContractEvidence} from '../domain/fleetLeaseContractEvidence.ts';
import type {LeaseCalendarAuthority,LeaseCalendarScope,LeaseCalendarSession,LeaseCalendarEvidence} from './fleetLeaseCalendar.ts';

type VehicleEpoch={vehicleId:string;vehicleEpoch:string};
export type LeaseSnapshotGrant={
  scope:LeaseCalendarScope;
  vehicles:readonly VehicleEpoch[];
  manifestDigest:string;
};
export interface LeaseSnapshotSource {
  // Independent canonical authorization + immutable manifest for the entire allowed
  // organization snapshot. No caller-selected organization, epoch or revision.
  select(q:Queryable,caller:LeaseCalendarSession):Promise<LeaseSnapshotGrant|null>;
  // Must independently validate the exact complete document-bound revision tuples,
  // not echo the requested digests or treat document IDs as proof.
  verifiedDocuments(q:Queryable,caller:LeaseCalendarSession,scope:LeaseCalendarScope,
    rows:readonly Readonly<LeaseContractEvidence>[]):Promise<readonly string[]>;
  // Fresh live ACL, irreversible epoch, source version, manifest and document
  // revocation fence. A version must never be reused after a scope/source change.
  stillCurrent(q:Queryable,caller:LeaseCalendarSession,scope:LeaseCalendarScope):Promise<boolean>;
}
const MAX=5000;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const validCaller=(c:LeaseCalendarSession)=>!!c&&uuid(c.actorId)&&digest(c.sessionHash);
const validScope=(s:LeaseCalendarScope)=>!!s&&id(s.organizationId)&&id(s.authorityEpoch)&&id(s.snapshotRevision);
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
export function leaseContractRevisionDigest(r:Readonly<LeaseContractEvidence>):string{
  return sha(['fleet_lease_revision_v1',r.organizationId,r.authorityEpoch,r.contractId,
    r.vehicleId,r.vehicleEpoch,r.kind,r.revision,r.state,r.startOn,r.endOn,
    r.assetOwnerPartyId,r.fleetPartyId,r.documentRevisionId,r.maintenance,r.repair]);
}
export function leaseContractManifestDigest(scope:LeaseCalendarScope,vehicles:readonly VehicleEpoch[],
  rows:readonly LeaseContractEvidence[]):string {
  const members=vehicles.map(v=>[v.vehicleId,v.vehicleEpoch]).sort((a,b)=>cmp(a[0]!,b[0]!));
  return sha(['fleet_lease_manifest_v1',scope.organizationId,scope.authorityEpoch,scope.snapshotRevision,
    members,rows.map(leaseContractRevisionDigest).sort(cmp)]);
}
function vehicleMap(vehicles:readonly VehicleEpoch[]):Map<string,string>|null{
  if(!Array.isArray(vehicles)||vehicles.length>MAX)return null;
  const result=new Map<string,string>();
  for(const v of vehicles){
    if(!v||!uuid(v.vehicleId)||!id(v.vehicleEpoch)||result.has(v.vehicleId))return null;
    result.set(v.vehicleId,v.vehicleEpoch);
  }
  return result;
}

/** Shared bounded canonical row read. Caller must establish scope and transaction. */
export async function readFleetLeaseContractRows(q:Queryable,scope:LeaseCalendarScope):Promise<LeaseContractEvidence[]>{
  return q.query<LeaseContractEvidence>(`
          select organization_id as "organizationId", authority_epoch as "authorityEpoch",
            contract_id as "contractId", vehicle_id::text as "vehicleId", vehicle_epoch as "vehicleEpoch",
            kind, revision, state, to_char(start_on,'YYYY-MM-DD') as "startOn",
            to_char(end_on,'YYYY-MM-DD') as "endOn", asset_owner_party_id as "assetOwnerPartyId",
            fleet_party_id as "fleetPartyId", document_revision_id as "documentRevisionId",
            maintenance, repair
          from fleet_lease_contract_revisions
          where organization_id=$1 and authority_epoch=$2
          order by contract_id, revision limit 5001`,[scope.organizationId,scope.authorityEpoch]);
}

/** Internal adapter for the existing D calendar authority; q must be the same
 * bounded PostgreSQL snapshot transaction. Not an HTTP or standalone ACL.
 * The injected canonical source is mandatory, including for an empty result.
 */
export function createFleetLeaseContractSnapshot(source:LeaseSnapshotSource):LeaseCalendarAuthority{
  return {
    async read(q,caller):Promise<LeaseCalendarEvidence|null>{
      if(!validCaller(caller))return null;
      const identity={...caller};
      try{
        const grant=await source.select(q,{...identity});
        if(!grant||!validScope(grant.scope)||!digest(grant.manifestDigest))return null;
        const scope={...grant.scope}, expected=grant.manifestDigest;
        const members=vehicleMap(grant.vehicles);
        if(!members)return null;
        const vehicles=Array.from(members,([vehicleId,vehicleEpoch])=>({vehicleId,vehicleEpoch}));
        const raw=await readFleetLeaseContractRows(q,scope);
        if(!Array.isArray(raw)||raw.length>MAX)return null;
        const rows=raw.map(r=>Object.freeze({...r}));
        // Validate structural history first; the placeholder is NOT returned as proof.
        const input={organizationId:scope.organizationId,authorityEpoch:scope.authorityEpoch,
          coverage:'complete' as const,currentVehicles:members,rows};
        if(projectLeaseContractEvidence(input,()=>true).status!=='complete')return null;
        if(leaseContractManifestDigest(scope,vehicles,rows)!==expected)return null;
        const required=rows.filter(r=>r.state!=='unconfirmed');
        const wanted=new Set(required.map(leaseContractRevisionDigest));
        if(wanted.size!==required.length)return null;
        const verified=await source.verifiedDocuments(q,{...identity},{...scope},Object.freeze(required));
        if(!Array.isArray(verified)||verified.length!==wanted.size)return null;
        const approved=new Set<string>();
        for(const key of verified){
          if(!digest(key)||!wanted.has(key)||approved.has(key))return null;
          approved.add(key);
        }
        const report=projectLeaseContractEvidence(input,r=>approved.has(leaseContractRevisionDigest(r)));
        if(report.status!=='complete'||await source.stillCurrent(q,{...identity},{...scope})!==true)return null;
        return {scope,coverage:'complete',revisions:report.revisions};
      }catch{return null;}
    },
    async stillCurrent(q,caller,scope){
      if(!validCaller(caller)||!validScope(scope))return false;
      try{return await source.stillCurrent(q,{...caller},{...scope})===true;}catch{return false;}
    }
  };
}
