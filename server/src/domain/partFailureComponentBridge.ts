import {projectFleetComponents, type ComponentEvent, type ComponentScope} from './fleetComponentLifecycle.ts';
import {partFailureCohort, type FailureCohortPolicy, type PartIdentity} from './partFailureCohort.ts';
import {validCalendarDate, type InstalledPartHistory, type MileageEvidence, type PartHistoryEvent} from './partFailureEvidence.ts';

type Coverage='complete'|'partial'|'unavailable';
export interface InstallationProof {
  installationEventId:string;
  componentId:string;
  /** Exact independently verified catalog mapping, not manufacturer/article free text. */
  part:PartIdentity|null;
  partVerified:boolean;
  installationConfirmed:boolean;
  mileage?:MileageEvidence|null;
  historyCoverage:Coverage;
  observations:readonly (Omit<PartHistoryEvent,'on'|'kind'> & {
    kind:'failure'|'functioning'|'unknown';
    atMs:number;
    recordedAtMs:number;
    installationEventId:string;
    componentId:string;
  })[];
}
export interface ComponentFailureStream {
  scope:ComponentScope;
  coverage:Coverage;
  /** Canonical complete ordered prefix through cutoff, including registration. */
  events:readonly ComponentEvent[];
  proofs:readonly InstallationProof[];
}

const DAY=86_400_000;
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const id=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=160&&s===s.trim()&&!/[\x00-\x1f\x7f]/.test(s);
const validPart=(p:PartIdentity|null):p is PartIdentity=>!!p&&[p.manufacturerId,p.articleId,p.variantId].every(id);
const samePart=(a:PartIdentity,b:PartIdentity)=>a.manufacturerId===b.manufacturerId&&a.articleId===b.articleId&&a.variantId===b.variantId;
const day=(ms:number)=>new Date(ms).toISOString().slice(0,10);
export function failureCutoffMs(asOf:string){
  if(!validCalendarDate(asOf))throw new Error('invalid_failure_as_of');
  const t=Date.parse(asOf+'T00:00:00.000Z')+DAY-1;
  if(!uint(t))throw new Error('invalid_failure_as_of');
  return t;
}
const matchesKm=(proof:MileageEvidence|null|undefined,recorded:number|null)=>
  !!proof&&proof.verified===true&&id(proof.epochId)&&uint(proof.km)&&proof.km===recorded;

/** Only physical installed events open exposure. Reposition is not a new
 * installation; removal censors, never establishes failure. The trusted
 * reader must independently establish coverage and exact proofs.
 */
export function bridgeComponentFailures(
  organizationId:string,policy:FailureCohortPolicy,streams:readonly ComponentFailureStream[],
){
  partFailureCohort(policy,[]);
  const cutoff=failureCutoffMs(policy.asOf);
  if(!id(organizationId)||!Array.isArray(streams)||streams.length>10000)
    throw new Error('invalid_failure_component_scope');
  const histories:InstalledPartHistory[]=[];
  const vehicles=new Set<string>(),installationIds=new Set<string>();
  let coverage:Coverage='complete';
  for(const stream of streams){
    if(stream.scope.organizationId!==organizationId||!id(stream.scope.vehicleId)||vehicles.has(stream.scope.vehicleId))
      throw new Error('invalid_failure_component_scope');
    vehicles.add(stream.scope.vehicleId);
    if(stream.coverage!=='complete'){coverage='partial';continue;}
    projectFleetComponents(stream.scope,stream.events,cutoff);
    if(!Array.isArray(stream.proofs)||stream.proofs.length>10000)throw new Error('invalid_failure_proofs');
    const proofs=new Map<string,InstallationProof>();
    for(const proof of stream.proofs){
      if(!id(proof.installationEventId)||!id(proof.componentId)||proofs.has(proof.installationEventId))
        throw new Error('invalid_failure_proofs');
      proofs.set(proof.installationEventId,proof);
    }
    const active=new Map<string,Extract<ComponentEvent,{kind:'installed'}>>();
    const removals=new Map<string,Extract<ComponentEvent,{kind:'removed'}>>();
    const installations:Extract<ComponentEvent,{kind:'installed'}>[]=[];
    for(const event of stream.events){
      if(event.kind==='installed'){
        if(!id(event.id)||installationIds.has(event.id))throw new Error('duplicate_installation');
        installationIds.add(event.id);
        installations.push(event);active.set(event.componentId,event);
      }else if(event.kind==='removed'){
        const installed=active.get(event.componentId);
        if(!installed)throw new Error('invalid_failure_removal');
        removals.set(installed.id,event);active.delete(event.componentId);
      }
    }
    const byId=new Map(installations.map(e=>[e.id,e]));
    for(const proof of proofs.values()){
      const event=byId.get(proof.installationEventId);
      if(!event||event.componentId!==proof.componentId)throw new Error('invalid_failure_proof_binding');
    }
    for(const event of installations){
      const installedOn=day(event.atMs);
      if(installedOn<policy.installedFrom||installedOn>=policy.installedBefore)continue;
      const proof=proofs.get(event.id);
      // An unresolved identity could belong to the requested cohort.
      if(!proof||proof.partVerified!==true||!validPart(proof.part)){coverage='partial';continue;}
      if(!samePart(proof.part,policy.part))continue;
      const removed=removals.get(event.id);
      let historyCoverage=proof.historyCoverage==='complete'?'complete' as const:'partial' as const;
      const observations:PartHistoryEvent[]=[];
      const seen=new Set<string>(removed?[removed.id]:[]);
      if(!Array.isArray(proof.observations)||proof.observations.length>9999)
        throw new Error('invalid_failure_observations');
      for(const obs of proof.observations){
        if(obs.installationEventId!==event.id||obs.componentId!==event.componentId||!id(obs.id)||seen.has(obs.id))
          throw new Error('invalid_failure_observation_binding');
        seen.add(obs.id);
        if(!uint(obs.atMs)||!uint(obs.recordedAtMs)||obs.recordedAtMs<obs.atMs||obs.recordedAtMs>cutoff||
          obs.atMs<event.atMs||obs.atMs>cutoff||(removed&&obs.atMs>removed.atMs)||
          !['failure','functioning','unknown'].includes(obs.kind)){
          historyCoverage='partial';continue;
        }
        observations.push({id:obs.id,on:day(obs.atMs),kind:obs.kind,confirmed:obs.confirmed===true,
          mileage:obs.mileage??null,cause:obs.cause??null,causeConfirmed:obs.causeConfirmed===true});
      }
      if(removed)observations.push({id:removed.id,on:day(removed.atMs),kind:'removed',confirmed:true});
      // Mileage must independently corroborate the canonical recorded reading.
      // No continuity is inferred from monotonically increasing stream values.
      histories.push({installationId:event.id,vehicleId:stream.scope.vehicleId,part:{...proof.part},
        installedOn,installationConfirmed:proof.installationConfirmed===true,
        mileage:matchesKm(proof.mileage,event.odometerKm)?proof.mileage:null,
        historyCoverage,events:observations});
      if(histories.length>100000)throw new Error('failure_cohort_limit');
    }
  }
  return {coverage,histories};
}
