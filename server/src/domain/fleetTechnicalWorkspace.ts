import {fleetTechnicalReadiness,type FleetMemberWindow,type ReadinessEvidence,type TimeWindow} from './fleetTechnicalReadiness.ts';
import type {projectFleetDefect,DefectPriority,DefectStatus} from './fleetDefectLifecycle.ts';
import type {projectFleetProcurement} from './fleetProcurement.ts';
import type {planFleetSharedDemand} from './fleetSharedDemandPlan.ts';
type Defect=ReturnType<typeof projectFleetDefect>;
type Purchase=ReturnType<typeof projectFleetProcurement>;
type SharedPlan=ReturnType<typeof planFleetSharedDemand>;
export type WorkspaceAudience='mechanic'|'owner';
type Section<T>={complete:boolean;items:readonly T[]}|null;
export type WorkspaceInput={organizationId:string;audience:WorkspaceAudience;asOfMs:number;
  vehicles:Section<{vehicleId:string;label:string}>;
  defects:Section<Defect>;
  // Owner-only aggregate sections. Mechanic access never implies access
  // to the whole warehouse or purchase register.
  purchases:Section<Purchase>;
  demand:SharedPlan|null;
  readiness:{period:TimeWindow;members:readonly FleetMemberWindow[];evidence:readonly ReadinessEvidence[]}|null};
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const fail=():never=>{throw Error('invalid_technical_workspace_snapshot');};
const priorities:readonly DefectPriority[]=['critical','urgent','unclassified','routine'];
const statuses:readonly DefectStatus[]=['open','deferred','in_repair','awaiting_confirmation','resolved'];
const purchaseStates=['draft','submitted','approved','partially_received','received','closed_short','cancelled','rejected'] as const;
function section<T>(v:Section<T>,max:number){if(v!==null&&(typeof v.complete!=='boolean'||v.items.length>max))fail();}
export function buildFleetTechnicalWorkspace(input:WorkspaceInput){
  const {organizationId,audience,asOfMs,vehicles,defects,purchases,demand,readiness}=input;
  if(!text(organizationId)||!uint(asOfMs)||!['mechanic','owner'].includes(audience))fail();
  if(audience==='mechanic'&&(purchases!==null||demand!==null||readiness!==null))fail();
  section(vehicles,5000);section(defects,20000);section(purchases,5000);
  const knownVehicles=new Map<string,string>();
  for(const v of vehicles?.items??[]){
    if(!text(v.vehicleId)||!text(v.label)||v.label.length>200||knownVehicles.has(v.vehicleId))fail();
    knownVehicles.set(v.vehicleId,v.label);
  }
  if(defects!==null&&vehicles===null)fail();
  const ids=new Set<string>();
  const open=(defects?.items??[]).filter(d=>{
    const key=JSON.stringify([d.vehicleId,d.defectId]);
    if(d.ownerId!==organizationId||!knownVehicles.has(d.vehicleId)||!text(d.defectId)||ids.has(key)||
      !statuses.includes(d.status)||!priorities.includes(d.priority)||!text(d.description)||d.description.length>2000||
      !uint(d.reportedAtMs)||!uint(d.lastEventAtMs)||d.lastEventAtMs<d.reportedAtMs||d.lastEventAtMs>asOfMs||
      (d.dueMs!==null&&!uint(d.dueMs))||d.roadworthiness!=='not_assessed'||
      d.overdue!==(d.status!=='resolved'&&d.dueMs!==null&&asOfMs>d.dueMs))fail();
    ids.add(key);return d.status!=='resolved';
  });
  open.sort((a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority)||
    Number(b.overdue)-Number(a.overdue)||(a.dueMs??Number.MAX_SAFE_INTEGER)-(b.dueMs??Number.MAX_SAFE_INTEGER)||
    a.reportedAtMs-b.reportedAtMs||a.vehicleId.localeCompare(b.vehicleId)||a.defectId.localeCompare(b.defectId));
  const defectSummary=defects===null?null:{
    complete:!!vehicles?.complete&&defects.complete,observedUnresolved:open.length,
    observedCritical:open.filter(d=>d.priority==='critical').length,
    observedOverdue:open.filter(d=>d.overdue).length,
    observedUnassigned:open.filter(d=>d.responsibleId===null).length,
    observedInRepair:open.filter(d=>d.status==='in_repair').length,
    observedAwaitingConfirmation:open.filter(d=>d.status==='awaiting_confirmation').length,
    observedAffectedVehicles:new Set(open.map(d=>d.vehicleId)).size,
    queue:open.slice(0,30).map(d=>({vehicleId:d.vehicleId,vehicleLabel:knownVehicles.get(d.vehicleId)!,
      defectId:d.defectId,description:d.description,priority:d.priority,status:d.status,dueMs:d.dueMs,
      overdue:d.overdue,assigned:d.responsibleId!==null})),
    more:open.length>30};
  let purchaseSummary=null;
  if(purchases!==null){
    const seen=new Set<string>();
    for(const p of purchases.items){
      if(p.organizationId!==organizationId||!text(p.requestId)||seen.has(p.requestId)||!purchaseStates.includes(p.state)||
        !uint(p.lastEventAtMs)||p.lastEventAtMs>asOfMs)fail();
      seen.add(p.requestId);
    }
    purchaseSummary={complete:purchases.complete,
      observedAwaitingApproval:purchases.items.filter(p=>p.state==='submitted').length,
      observedAwaitingDelivery:purchases.items.filter(p=>p.state==='approved'||p.state==='partially_received').length,
      observedClosedShort:purchases.items.filter(p=>p.state==='closed_short').length};
  }
  let stockSummary=null;
  if(demand!==null){
    if(demand.organizationId!==organizationId||demand.asOfMs!==asOfMs||
      demand.reservationCreated!==false||demand.purchaseCreated!==false||demand.roadworthinessAssessed!==false||
      demand.skuCount!==demand.items.length||demand.items.length>1000)fail();
    const seen=new Set<string>();
    for(const i of demand.items){
      if(!text(i.skuId)||seen.has(i.skuId)||typeof i.complete!=='boolean'||
        (i.additionalShortfall!==null&&!uint(i.additionalShortfall))||
        (i.complete!==(i.additionalShortfall!==null)))fail();
      seen.add(i.skuId);
    }
    if(demand.complete&&demand.items.some(i=>!i.complete))fail();
    stockSummary={complete:demand.complete,observedSkuCount:demand.skuCount,
      observedShortageSkuCount:demand.items.filter(i=>i.complete&&i.additionalShortfall!>0).length,
      observedUnknownSkuCount:demand.items.filter(i=>!i.complete).length};
  }
  let readinessSummary=null;
  if(readiness!==null){
    if(readiness.period.toMs>asOfMs||readiness.period.toMs-readiness.period.fromMs>366*86400000||
      readiness.members.length>50000||readiness.evidence.length>100000)fail();
    const r=fleetTechnicalReadiness(readiness.period,readiness.members,readiness.evidence);
    // Historical membership may include vehicles no longer in current list;
    // the source must separately authorize the historical cohort.
    const {rows:_rows,...summary}=r;readinessSummary=summary;
  }
  return {organizationId,audience,asOfMs,vehicles:vehicles===null?null:{complete:vehicles.complete,observedCount:knownVehicles.size},
    defects:defectSummary,purchases:purchaseSummary,stock:stockSummary,readiness:readinessSummary,
    roadworthinessAssessed:false as const,purchaseCreated:false as const};
}
