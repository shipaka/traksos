import type {Db,Queryable} from '../db/index.ts';
import {projectLeaseContractEvidence,type LeaseContractEvidence} from '../domain/fleetLeaseContractEvidence.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest,readFleetLeaseContractRows,
  type LeaseSnapshotGrant,type LeaseSnapshotSource} from './fleetLeaseContractSnapshot.ts';
import type {LeaseCalendarSession,LeaseCalendarScope} from './fleetLeaseCalendar.ts';

export type LeaseAppendCommand={requestId:string;expectedRevision:number;row:LeaseContractEvidence};
type Grant=LeaseSnapshotGrant & {nextSnapshotRevision:string};
export interface LeaseAppendAuthority extends Pick<LeaseSnapshotSource,'verifiedDocuments'|'stillCurrent'> {
  // Acquire canonical organization/authority and vehicle locks, verify write ACL,
  // current session, exact parties and evidence scope; all competing writes and
  // authority invalidation must share the same lock order. No network effects.
  lockAndAuthorize(q:Queryable,caller:LeaseCalendarSession,command:Readonly<LeaseAppendCommand>):Promise<Grant|null>;
  // Must independently validate the proposed lifecycle/period and legal evidence.
  // Never infer party or financial powers from fleet membership.
  approveChange(q:Queryable,caller:LeaseCalendarSession,scope:LeaseCalendarScope,
    command:Readonly<LeaseAppendCommand>):Promise<boolean>;
  // Atomically persist independently validated immutable source version/manifest
  // in this same transaction. Compare-and-set previous version, never reuse one.
  publish(q:Queryable,caller:LeaseCalendarSession,previous:LeaseCalendarScope,
    next:LeaseCalendarScope,manifestDigest:string):Promise<boolean>;
}
type Ack={status:'saved'|'replayed';revision:number}|{status:'unavailable'};
const hidden=():Ack=>({status:'unavailable'});
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const MAX=5000;
function reject():never{throw new Error('lease append unavailable');}

/** Candidate internal PG writer. No HTTP, default grants or side effects.
 * Any failure throws inside db.tx so append and publication roll back together.
 * An uncertain commit can be retried only with the same exact command UUID.
 */
export async function appendFleetLeaseContract(db:Db,caller:LeaseCalendarSession,
  cmd:LeaseAppendCommand,authority:LeaseAppendAuthority):Promise<Ack>{
  if(db.driver!=='pg'||!caller||!uuid(caller.actorId)||!hash(caller.sessionHash)||
    !cmd||!uuid(cmd.requestId)||!Number.isInteger(cmd.expectedRevision)||
    cmd.expectedRevision<0||cmd.expectedRevision>=2147483647||!cmd.row||
    !uuid(cmd.row.vehicleId)||cmd.row.revision!==cmd.expectedRevision+1)return hidden();
  const identity=Object.freeze({...caller});
  const command=Object.freeze({requestId:cmd.requestId,expectedRevision:cmd.expectedRevision,
    row:Object.freeze({...cmd.row})});
  const candidate=command.row;
  try{
    return await db.tx<Ack>(async q=>{
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      const grant=await authority.lockAndAuthorize(q,identity,command);
      if(!grant||!grant.scope||!id(grant.scope.organizationId)||!id(grant.scope.authorityEpoch)||
        !id(grant.scope.snapshotRevision)||!id(grant.nextSnapshotRevision)||
        grant.nextSnapshotRevision===grant.scope.snapshotRevision||!hash(grant.manifestDigest)||
        !Array.isArray(grant.vehicles)||grant.vehicles.length>MAX)reject();
      const scope={...grant.scope}, nextRevision=grant.nextSnapshotRevision, expected=grant.manifestDigest;
      if(candidate.organizationId!==scope.organizationId||candidate.authorityEpoch!==scope.authorityEpoch)reject();
      const members=new Map<string,string>();
      for(const v of grant.vehicles){
        if(!v||!uuid(v.vehicleId)||!id(v.vehicleEpoch)||members.has(v.vehicleId))reject();
        members.set(v.vehicleId,v.vehicleEpoch);
      }
      if(members.get(candidate.vehicleId)!==candidate.vehicleEpoch)reject();
      const vehicles=Array.from(members,([vehicleId,vehicleEpoch])=>({vehicleId,vehicleEpoch}));
      const raw=await readFleetLeaseContractRows(q,scope);
      if(!Array.isArray(raw)||raw.length>MAX)reject();
      const rows=raw.map(r=>Object.freeze({...r}));
      const input={organizationId:scope.organizationId,authorityEpoch:scope.authorityEpoch,
        coverage:'complete' as const,currentVehicles:members,rows};
      if(projectLeaseContractEvidence(input,()=>true).status!=='complete'||
        leaseContractManifestDigest(scope,vehicles,rows)!==expected)reject();
      const receipts=await q.query<{actor_id:string;contract_id:string;revision:number}>(
        "select actor_id::text, contract_id, revision from fleet_lease_contract_revisions "+
        "where organization_id=$1 and authority_epoch=$2 and request_id=$3::uuid limit 2",
        [scope.organizationId,scope.authorityEpoch,command.requestId]);
      if(!Array.isArray(receipts)||receipts.length>1)reject();
      const replay=receipts.length===1;
      const history=rows.filter(r=>r.contractId===candidate.contractId).sort((a,b)=>a.revision-b.revision);
      const last=history[history.length-1];
      if(replay){
        const receipt=receipts[0]!;
        const stored=history.find(r=>r.revision===candidate.revision);
        if(receipt.actor_id!==identity.actorId||receipt.contract_id!==candidate.contractId||
          receipt.revision!==candidate.revision||!stored||
          leaseContractRevisionDigest(stored)!==leaseContractRevisionDigest(candidate))reject();
      }else{
        if(rows.length>=MAX||(last?.revision??0)!==command.expectedRevision)reject();
        // Pilot denies unconfirmed replacement of an effective contract and
        // termination before a confirmed contract. It does not interpret law.
        if(last?.state==='confirmed'&&candidate.state==='unconfirmed'||
          candidate.state==='ended'&&last?.state!=='confirmed')reject();
      }
      // Validate the replay payload itself, including null vs missing fields.
      const nextRows=replay?rows.map(r=>r.contractId===candidate.contractId&&r.revision===candidate.revision?candidate:r):[...rows,candidate];
      if(projectLeaseContractEvidence({...input,rows:nextRows},()=>true).status!=='complete')reject();
      // Conservative single non-ended contract per vehicle for the pilot.
      const latest=new Map<string,LeaseContractEvidence>();
      for(const row of nextRows)if((latest.get(row.contractId)?.revision??0)<row.revision)latest.set(row.contractId,row);
      const used=new Set<string>();
      for(const row of latest.values())if(row.state!=='ended'){
        if(used.has(row.vehicleId))reject();
        used.add(row.vehicleId);
      }
      const required=nextRows.filter(r=>r.state!=='unconfirmed');
      const wanted=new Set(required.map(leaseContractRevisionDigest));
      const proofs=await authority.verifiedDocuments(q,identity,{...scope},Object.freeze(required));
      if(!Array.isArray(proofs)||proofs.length!==wanted.size||wanted.size!==required.length)reject();
      const verified=new Set<string>();
      for(const proof of proofs){
        if(!hash(proof)||!wanted.has(proof)||verified.has(proof))reject();
        verified.add(proof);
      }
      if(projectLeaseContractEvidence({...input,rows:nextRows},r=>verified.has(leaseContractRevisionDigest(r))).status!=='complete'||
        await authority.stillCurrent(q,identity,{...scope})!==true)reject();
      if(replay)return {status:'replayed',revision:candidate.revision};
      if(await authority.approveChange(q,identity,{...scope},command)!==true)reject();
      if(await authority.stillCurrent(q,identity,{...scope})!==true)reject();
      const written=await q.query<{request_id:string;actor_id:string;revision:number}>(
        "insert into fleet_lease_contract_revisions (organization_id,authority_epoch,contract_id,revision,"+
        "vehicle_id,vehicle_epoch,kind,state,start_on,end_on,asset_owner_party_id,fleet_party_id,"+
        "document_revision_id,maintenance,repair,request_id,actor_id) "+
        "values($1,$2,$3,$4,$5::uuid,$6,$7,$8,$9::date,$10::date,$11,$12,$13,$14,$15,$16::uuid,$17::uuid) "+
        "returning request_id::text, actor_id::text, revision",
        [candidate.organizationId,candidate.authorityEpoch,candidate.contractId,candidate.revision,
          candidate.vehicleId,candidate.vehicleEpoch,candidate.kind,candidate.state,candidate.startOn,candidate.endOn,
          candidate.assetOwnerPartyId,candidate.fleetPartyId,candidate.documentRevisionId,candidate.maintenance,
          candidate.repair,command.requestId,identity.actorId]);
      if(!Array.isArray(written)||written.length!==1||written[0]?.request_id!==command.requestId||
        written[0]?.actor_id!==identity.actorId||written[0]?.revision!==candidate.revision)reject();
      const next={...scope,snapshotRevision:nextRevision};
      const nextManifest=leaseContractManifestDigest(next,vehicles,nextRows);
      if(await authority.publish(q,identity,{...scope},{...next},nextManifest)!==true||
        await authority.stillCurrent(q,identity,{...next})!==true)reject();
      return {status:'saved',revision:candidate.revision};
    });
  }catch{return hidden();}
}
