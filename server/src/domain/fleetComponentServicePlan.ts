import {projectVerifiedServiceCycles,type VerifiedServiceCycle} from './fleetComponentServiceCycles.ts';
import {projectFleetComponents,type ComponentScope,type ComponentEvent} from './fleetComponentLifecycle.ts';

export interface ComponentServicePolicy {
  componentId:string;
  installationEventId:string;
  revisionId:string;
  source:'owner_confirmed'|'manufacturer_document'|'integration_confirmed';
  /** Policy for this continuous installation, not guaranteed life or legal inspection. */
  intervalDays:number|null;
  intervalKm:number|null;
  leadDays:number;
  leadKm:number;
}
export interface VerifiedComponentOdometer {
  vehicleId:string;
  atMs:number;
  km:number;
  verified:true;
  /** Exact installation event IDs for which the source proved the same
   * odometer epoch/continuity from mounting to this reading. */
  continuousFromInstallationIds:readonly string[];
  /** Separate proof from confirmed service baseline to current reading. */
  continuousFromCycleRevisionIds?:readonly string[];
}
type AxisStatus='not_configured'|'unknown'|'scheduled'|'upcoming'|'due'|'overdue';
type Axis={status:AxisStatus;remaining:number|null};
const DAY=86400000;
const MAX_DATE=8640000000000000;
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const positive=(n:unknown):n is number=>uint(n)&&n>0;
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=200&&v.trim()===v;
const axis=(remaining:number,lead:number):Axis=>({remaining,status:remaining<0?'overdue':remaining===0?'due':remaining<=lead?'upcoming':'scheduled'});
const missing=(configured:boolean):Axis=>({status:configured?'unknown':'not_configured',remaining:null});
const attention=(a:Axis)=>a.status==='upcoming'||a.status==='due'||a.status==='overdue';
const priority:Record<AxisStatus,number>={not_configured:0,scheduled:1,unknown:2,upcoming:3,due:4,overdue:5};

/** Project an advisory plan from the canonical physical history. Only a
 * verified, fresh reading with continuity from the installation can be used
 * for km. Position changes never restart the service interval. */
export function projectComponentServicePlan(input:{
  scope:ComponentScope;events:readonly ComponentEvent[];asOfMs:number;
  policies:readonly ComponentServicePolicy[];odometer:VerifiedComponentOdometer|null;
  maxReadingAgeMs:number;
  /** Complete, verified chains for applicable current mounting policies. */
  cycles?:readonly VerifiedServiceCycle[];
}){
  const {scope,events,asOfMs,policies,odometer,maxReadingAgeMs}=input;
  if(!uint(asOfMs)||asOfMs>MAX_DATE||!positive(maxReadingAgeMs)||
    !Array.isArray(policies)||policies.length>10000)throw new Error('invalid_component_service_input');
  const lifecycle=projectFleetComponents(scope,events,asOfMs);
  const eventById=new Map(events.map(e=>[e.id,e]));
  const policyById=new Map<string,ComponentServicePolicy>();
  for(const p of policies){
    if(!p||!text(p.componentId)||!text(p.installationEventId)||!text(p.revisionId)||
      !['owner_confirmed','manufacturer_document','integration_confirmed'].includes(p.source)||
      (p.intervalDays===null&&p.intervalKm===null)||
      (p.intervalDays!==null&&(!positive(p.intervalDays)||p.intervalDays>Math.floor(MAX_DATE/DAY)))||
      (p.intervalKm!==null&&!positive(p.intervalKm))||!uint(p.leadDays)||!uint(p.leadKm)||
      (p.intervalDays!==null&&p.leadDays>p.intervalDays)||(p.intervalKm!==null&&p.leadKm>p.intervalKm)||
      policyById.has(p.componentId))throw new Error('invalid_component_service_policy');
    policyById.set(p.componentId,p);
  }
  const cycles=input.cycles??[];
  if(!Array.isArray(cycles)||cycles.length>10000)throw new Error('invalid_component_service_cycle_history');
  const cycleByComponent=new Map<string,VerifiedServiceCycle[]>(),allRevisions=new Set(policies.map(p=>p.revisionId));
  for(const c of cycles){
    if(!c||!text(c.componentId)||!text(c.revisionId)||allRevisions.has(c.revisionId))throw new Error('invalid_component_service_cycle_history');
    allRevisions.add(c.revisionId);const chain=cycleByComponent.get(c.componentId)??[];chain.push(c);cycleByComponent.set(c.componentId,chain);
  }
  const lastEvent=events[events.length-1];
  const readingValid=!!odometer&&odometer.verified===true&&odometer.vehicleId===scope.vehicleId&&
    uint(odometer.atMs)&&odometer.atMs<=asOfMs&&asOfMs-odometer.atMs<=maxReadingAgeMs&&
    uint(odometer.km)&&(!lastEvent||odometer.atMs>=lastEvent.atMs)&&
    (lifecycle.lastOdometerKm===null||odometer.km>=lifecycle.lastOdometerKm)&&
    Array.isArray(odometer.continuousFromInstallationIds)&&odometer.continuousFromInstallationIds.length<=10000&&
    odometer.continuousFromInstallationIds.every(text);
  const continuity=new Set(readingValid?odometer!.continuousFromInstallationIds:[]);
  const cycleProof=odometer?.continuousFromCycleRevisionIds;
  const continuousCycles=new Set(readingValid&&Array.isArray(cycleProof)&&cycleProof.length<=10000&&cycleProof.every(text)?cycleProof:[]);
  const items=lifecycle.items.filter(c=>c.state==='installed').map(c=>{
    // The latest position episode may be a reposition. Walk back through
    // atomic moves to the actual mount; a real remove/reinstall is a new run.
    let index=c.episodes.length-1;
    while(index>0){
      const current=c.episodes[index],previous=c.episodes[index-1];
      if(previous.removedEventId!==current.installedEventId||
        eventById.get(current.installedEventId)?.kind!=='repositioned')break;
      index--;
    }
    const mount=c.episodes[index],policy=policyById.get(c.componentId);
    const validPolicy=policy?.installationEventId===mount.installedEventId?policy:null;
    const chain=cycleByComponent.get(c.componentId)??[];
    if(chain.length&&(!validPolicy||chain.some(x=>x.installationEventId!==mount.installedEventId)))throw new Error('invalid_component_service_cycle_scope');
    cycleByComponent.delete(c.componentId);
    const cycle=validPolicy?projectVerifiedServiceCycles(scope,validPolicy,mount,chain,asOfMs):null;
    const revisionId=cycle?.revisionId??null;
    const baselineAtMs=cycle?.baselineAtMs??null,baselineKm=cycle?.baselineKm??null;
    let time:Axis=missing(false),km:Axis=missing(false);
    let dueAtMs:number|null=null,usedKm:number|null=null;
    if(validPolicy){
      time=missing(validPolicy.intervalDays!==null);km=missing(validPolicy.intervalKm!==null);
      if(validPolicy.intervalDays!==null){
        const deadline=cycle!.baselineAtMs+validPolicy.intervalDays*DAY;
        if(!uint(deadline)||deadline>MAX_DATE)throw new Error('invalid_component_service_deadline');
        dueAtMs=deadline;
        // Exact elapsed 24h intervals, not a local civil-date legal deadline.
        const remaining=deadline-asOfMs;
        time=axis(remaining,validPolicy.leadDays*DAY);
      }
      if(validPolicy.intervalKm!==null&&readingValid&&cycle&&
        (chain.length?continuousCycles.has(cycle.revisionId):continuity.has(mount.installedEventId))&&
        odometer!.atMs>=cycle.baselineAtMs&&baselineKm!==null&&odometer!.km>=baselineKm){
        usedKm=odometer!.km-baselineKm;
        km=axis(validPolicy.intervalKm-usedKm,validPolicy.leadKm);
      }
    }
    const status:AxisStatus=validPolicy?(priority[time.status]>=priority[km.status]?time.status:km.status):'unknown';
    const candidate=validPolicy&&(attention(time)||attention(km))?{
      key:JSON.stringify([scope.organizationId,scope.vehicleId,c.componentId,mount.installedEventId,revisionId]),
      kind:'component_service_review' as const,status,triggerTime:attention(time),triggerKm:attention(km),
    }:null;
    return {componentId:c.componentId,label:c.label,kind:c.kind,article:c.article,serial:c.serial,
      currentPosition:c.currentPosition,installationEventId:mount.installedEventId,installedAtMs:mount.installedAtMs,
      policyRevisionId:revisionId,rootPolicyRevisionId:validPolicy?.revisionId??null,
      serviceBaselineAtMs:baselineAtMs,serviceBaselineKm:baselineKm,serviceHistory:cycle?.history??[],policySource:validPolicy?.source??null,
      policyState:validPolicy?'configured' as const:policy?'stale_installation' as const:'unconfigured' as const,
      dueAtMs,time,km,usedKm,odometerAtMs:usedKm!==null?odometer!.atMs:null,status,candidate,
      roadworthinessAssessed:false as const};
  });
  if(cycleByComponent.size)throw new Error('invalid_component_service_cycle_scope');
  return {...scope,asOfMs,streamVersion:lifecycle.version,cycleHistoryMode:input.cycles===undefined?'legacy_mount_only' as const:'verified_cycles' as const,items,
    reminderCandidates:items.flatMap(c=>c.candidate?[{componentId:c.componentId,...c.candidate}]:[]),
    notificationSent:false as const,maintenanceCompleted:false as const};
}
