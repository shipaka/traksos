import {projectFleetComponents,type ComponentScope,type ComponentEvent} from './fleetComponentLifecycle.ts';
import {projectComponentReplacementHistory} from './fleetComponentReplacementHistory.ts';
import {projectFleetInternalRepair,type InternalRepairEvent} from './fleetInternalRepair.ts';
import {projectVerifiedServiceCycles,type VerifiedServiceCycle} from './fleetComponentServiceCycles.ts';
import type {ComponentServicePolicy} from './fleetComponentServicePlan.ts';
type Coverage='complete'|'partial'|'unavailable';
type Section<T>={coverage:Coverage;items:readonly T[]};
type WorkKind='internal_repair'|'external_repair';
export interface ConfirmedExternalWork extends ComponentScope{
  repairId:string;confirmationRef:string;finishedAtMs:number;confirmedAtMs:number;summary:string;verified:true;
}
export interface WorkAlias extends ComponentScope{
  sourceType:WorkKind;sourceRef:string;repairId:string;verified:true;
}
export interface LinkedPosting extends ComponentScope{
  payerId:string;repairKind:WorkKind;repairId:string;
  source:'ledger_entries'|'service_payment_events';operationId:string;verified:true;
}
export interface TechnicalHistoryInput{
  scope:ComponentScope;payerId:string;asOfMs:number;fromMs:number;toMs:number;
  internal:Section<{repairId:string;events:readonly InternalRepairEvent[]}>;
  external:Section<ConfirmedExternalWork>;
  components:{coverage:'complete'|'unavailable';events:readonly ComponentEvent[]};
  cycles:Section<{policy:ComponentServicePolicy;cycles:readonly VerifiedServiceCycle[]}>;
  aliases:readonly WorkAlias[];
  postings:Section<LinkedPosting>;
}
const stamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const text=(v:unknown,n=200):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=n;
const fail=():never=>{throw new Error('invalid_vehicle_technical_history');};
const key=(kind:string,id:string)=>JSON.stringify([kind,id]);
function section<T>(s:Section<T>,max:number){
  if(!s||!['complete','partial','unavailable'].includes(s.coverage)||!Array.isArray(s.items)||
    s.items.length>max||(s.coverage==='unavailable'&&s.items.length))fail();
}
export function buildVehicleTechnicalHistory(i:TechnicalHistoryInput){
  const {scope,payerId,asOfMs,fromMs,toMs}=i;
  if(!text(scope.organizationId)||!text(scope.vehicleId)||!text(payerId)||!stamp(asOfMs)||!stamp(fromMs)||!stamp(toMs)||
    fromMs>=toMs||toMs>asOfMs||toMs-fromMs>366*86400000)fail();
  const same=(s:ComponentScope)=>s.organizationId===scope.organizationId&&s.vehicleId===scope.vehicleId;
  const within=(t:number)=>t>=fromMs&&t<toMs;
  section(i.internal,5000);section(i.external,5000);section(i.cycles,10000);section(i.postings,10000);
  if(!Array.isArray(i.aliases)||i.aliases.length>20000||
    !['complete','unavailable'].includes(i.components.coverage)||
    (i.components.coverage==='unavailable'&&(i.components.events.length||i.cycles.items.length)))fail();
  type Work={kind:WorkKind;repairId:string;confirmationRef:string;finishedAtMs:number;confirmedAtMs:number;
    summary:string;materials:{skuId:string;issueId:string;quantity:number}[]|null};
  const works=new Map<string,Work>(),internalIds=new Set<string>(),materialIssues=new Set<string>();
  let totalEvents=0;
  for(const s of i.internal.items){
    if(!text(s.repairId)||internalIds.has(s.repairId)||(totalEvents+=s.events.length)>100000)fail();
    internalIds.add(s.repairId);
    const r=projectFleetInternalRepair({...scope,repairId:s.repairId},s.events,asOfMs);
    if(r.state!=='confirmed')continue;
    if(!r.report||r.confirmedAtMs===null||r.confirmationRef===null)fail();
    const report=r.report!,materials=report.materials.map(m=>{
      const k=key(m.skuId,m.issueId);if(materialIssues.has(k))fail();materialIssues.add(k);
      return {skuId:m.skuId,issueId:m.issueId,quantity:m.quantity};
    });
    works.set(key('internal_repair',s.repairId),{kind:'internal_repair',repairId:s.repairId,confirmationRef:r.confirmationRef!,
      finishedAtMs:report.finishedAtMs,confirmedAtMs:r.confirmedAtMs!,summary:report.workSummary,materials});
  }
  for(const r of i.external.items){
    if(!same(r)||r.verified!==true||!text(r.repairId)||!text(r.confirmationRef)||!text(r.summary,4000)||
      !stamp(r.finishedAtMs)||!stamp(r.confirmedAtMs)||r.finishedAtMs>r.confirmedAtMs||r.confirmedAtMs>asOfMs||
      works.has(key('external_repair',r.repairId)))fail();
    works.set(key('external_repair',r.repairId),{kind:'external_repair',repairId:r.repairId,
      confirmationRef:r.confirmationRef,finishedAtMs:r.finishedAtMs,confirmedAtMs:r.confirmedAtMs,summary:r.summary,materials:null});
  }
  const aliases=new Map<string,string>();
  for(const a of i.aliases){
    const k=key(a.sourceType,a.sourceRef),target=key(a.sourceType,a.repairId);
    if(!same(a)||a.verified!==true||!text(a.sourceRef)||!works.has(target)||aliases.has(k))fail();
    aliases.set(k,target);
  }
  const link=(kind:string,id:string)=>aliases.get(key(kind,id))??null;
  const history=i.components.coverage==='complete'?projectComponentReplacementHistory(scope,i.components.events,{fromMs,toMs},asOfMs):null;
  const changes=(history?.changes??[]).map(c=>({
    eventId:c.eventId,componentId:c.component.componentId,label:c.component.label,
    article:c.component.article,serial:c.component.serial,kind:c.kind,atMs:c.atMs,odometerKm:c.odometerKm,
    fromPosition:c.fromPosition,toPosition:c.toPosition,sourceType:c.evidence.sourceType,
    workKey:link(c.evidence.sourceType,c.evidence.sourceRef)
  }));
  const lifecycle=i.components.coverage==='complete'?projectFleetComponents(scope,i.components.events,asOfMs):null;
  const eventById=new Map(i.components.events.map(e=>[e.id,e]));
  const chainKeys=new Set<string>(),revisions=new Set<string>(),cycleRows:{componentId:string;label:string;installationEventId:string;
    revisionId:string;finishedAtMs:number;confirmedAtMs:number;baselineKm:number|null;workKey:string}[]=[];
  let cycleCount=0;
  for(const chain of i.cycles.items){
    const p=chain.policy,k=key(p.componentId,p.installationEventId);
    if(chainKeys.has(k)||revisions.has(p.revisionId)||(cycleCount+=chain.cycles.length)>20000)fail();
    chainKeys.add(k);revisions.add(p.revisionId);
    const c=lifecycle?.items.find(x=>x.componentId===p.componentId);
    const n=c?.episodes.findIndex(e=>e.installedEventId===p.installationEventId)??-1;
    if(!c||n<0||eventById.get(p.installationEventId)?.kind!=='installed')fail();
    const component=c!,mount=component.episodes[n];
    let last=n;
    while(last+1<component.episodes.length&&component.episodes[last].removedEventId===component.episodes[last+1].installedEventId&&
      eventById.get(component.episodes[last+1].installedEventId)?.kind==='repositioned')last++;
    const end=component.episodes[last].removedAtMs;
    for(const v of chain.cycles){
      if(revisions.has(v.revisionId)||(end!==null&&v.evidence.finishedAtMs>=end))fail();
      revisions.add(v.revisionId);
      const w=works.get(key(v.evidence.kind,v.evidence.repairId));
      if(!w||w.confirmationRef!==v.evidence.confirmationRef||w.finishedAtMs!==v.evidence.finishedAtMs||w.confirmedAtMs!==v.evidence.confirmedAtMs)fail();
    }
    const cycle=projectVerifiedServiceCycles(scope,p,mount,chain.cycles,asOfMs);
    for(const h of cycle.history)if(within(h.finishedAtMs))cycleRows.push({componentId:p.componentId,label:component.label,
      installationEventId:p.installationEventId,revisionId:h.revisionId,finishedAtMs:h.finishedAtMs,confirmedAtMs:h.confirmedAtMs,
      baselineKm:h.baselineKm,workKey:key(h.kind,h.repairId)});
  }
  const postingKeys=new Set<string>(),postings=new Map<string,{source:LinkedPosting['source'];operationId:string}[]>();
  for(const p of i.postings.items){
    const k=key(p.source,p.operationId),target=key(p.repairKind,p.repairId);
    if(!same(p)||p.payerId!==payerId||p.verified!==true||!['ledger_entries','service_payment_events'].includes(p.source)||
      !text(p.operationId)||postingKeys.has(k)||!works.has(target))fail();
    postingKeys.add(k);const list=postings.get(target)??[];list.push({source:p.source,operationId:p.operationId});postings.set(target,list);
  }
  // One work record per canonical kind/id. Component changes and service cycles
  // are separately timed evidence, not additional jobs or additional costs.
  const workRows=[...works.entries()].filter(([,w])=>within(w.finishedAtMs)).map(([workKey,w])=>({
    workKey,kind:w.kind,repairId:w.repairId,finishedAtMs:w.finishedAtMs,confirmedAtMs:w.confirmedAtMs,summary:w.summary,
    materials:w.materials,postingRefs:postings.get(workKey)??[]
  })).sort((a,b)=>b.finishedAtMs-a.finishedAtMs||a.workKey.localeCompare(b.workKey));
  const order=(a:{atMs:number;eventId:string;componentId:string},b:{atMs:number;eventId:string;componentId:string})=>
    b.atMs-a.atMs||a.eventId.localeCompare(b.eventId)||a.componentId.localeCompare(b.componentId);
  changes.sort(order);cycleRows.sort((a,b)=>b.finishedAtMs-a.finishedAtMs||a.revisionId.localeCompare(b.revisionId));
  return {...scope,asOfMs,fromMs,toMs,coverage:{internal:i.internal.coverage,external:i.external.coverage,
    components:i.components.coverage,cycles:i.cycles.coverage,postings:i.postings.coverage},
    works:workRows,componentChanges:changes,serviceCycles:cycleRows,
    costTotalsCalculated:false as const,materialsProveInstallation:false as const,roadworthinessAssessed:false as const};
}
