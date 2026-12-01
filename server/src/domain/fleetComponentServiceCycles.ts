import type {ComponentScope} from './fleetComponentLifecycle.ts';
import type {ComponentServicePolicy} from './fleetComponentServicePlan.ts';

/** Read-side evidence, not a command. Source must establish independently
 * confirmed service coverage of the exact prior cycle and continuous mount. */
export interface VerifiedServiceCycle {
  organizationId:string;vehicleId:string;componentId:string;installationEventId:string;
  previousRevisionId:string;revisionId:string;rootPolicyRevisionId:string;
  evidence:{kind:'internal_repair'|'external_repair';repairId:string;confirmationRef:string;
    finishedAtMs:number;confirmedAtMs:number;recordedAtMs:number;verified:true};
  baselineMileage:{km:number;verified:true;continuousFromPrevious:true}|null;
}
const text=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=200&&v.trim()===v;
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const ms=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
function fail():never{throw new Error('invalid_component_service_cycle_history');}

/** No branching, gaps or repeated evidence in a single mounting interval.
 * A new revision restarts only the service interval, not physical life. */
export function projectVerifiedServiceCycles(scope:ComponentScope,policy:ComponentServicePolicy,
  mount:{installedAtMs:number;installedOdometerKm:number|null},cycles:readonly VerifiedServiceCycle[],asOfMs:number){
  if(!ms(asOfMs)||!ms(mount.installedAtMs)||mount.installedAtMs>asOfMs||
    (mount.installedOdometerKm!==null&&!uint(mount.installedOdometerKm))||cycles.length>1000)fail();
  let revisionId=policy.revisionId,baselineAtMs=mount.installedAtMs,baselineKm=mount.installedOdometerKm;
  let lastRecorded=mount.installedAtMs,lastKnownKm=baselineKm;
  const seen=new Set([revisionId]),repairs=new Set<string>(),confirmations=new Set<string>();
  const history=[];
  for(const c of cycles){
    const e=c?.evidence,m=c?.baselineMileage;
    if(!c||c.organizationId!==scope.organizationId||c.vehicleId!==scope.vehicleId||
      c.componentId!==policy.componentId||c.installationEventId!==policy.installationEventId||
      c.rootPolicyRevisionId!==policy.revisionId||c.previousRevisionId!==revisionId||
      !text(c.revisionId)||seen.has(c.revisionId)||!e||e.verified!==true||
      !['internal_repair','external_repair'].includes(e.kind)||!text(e.repairId)||!text(e.confirmationRef)||
      repairs.has(JSON.stringify([e.kind,e.repairId]))||confirmations.has(e.confirmationRef)||
      !ms(e.finishedAtMs)||!ms(e.confirmedAtMs)||!ms(e.recordedAtMs)||
      e.finishedAtMs<=baselineAtMs||e.finishedAtMs>e.confirmedAtMs||
      e.confirmedAtMs>e.recordedAtMs||e.recordedAtMs<lastRecorded||e.recordedAtMs>asOfMs||
      (m!==null&&(!m||m.verified!==true||m.continuousFromPrevious!==true||!uint(m.km)||
        (lastKnownKm!==null&&m.km<lastKnownKm))))fail();
    seen.add(c.revisionId);repairs.add(JSON.stringify([e.kind,e.repairId]));confirmations.add(e.confirmationRef);
    revisionId=c.revisionId;baselineAtMs=e.finishedAtMs;baselineKm=m?.km??null;
    if(baselineKm!==null)lastKnownKm=baselineKm;
    lastRecorded=e.recordedAtMs;
    history.push({revisionId,previousRevisionId:c.previousRevisionId,kind:e.kind,repairId:e.repairId,
      confirmationRef:e.confirmationRef,finishedAtMs:e.finishedAtMs,confirmedAtMs:e.confirmedAtMs,baselineKm});
  }
  return {rootPolicyRevisionId:policy.revisionId,revisionId,baselineAtMs,baselineKm,lastRecordedAtMs:lastRecorded,
    history,physicalLifeReset:false as const};
}
