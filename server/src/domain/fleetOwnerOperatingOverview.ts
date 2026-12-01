import {projectFleetInternalRepair} from './fleetInternalRepair.ts';
import {summarizeFleetDowntimeCauses,type DowntimeCauseInput} from './fleetDowntimeCauses.ts';
import type {TimeWindow} from './fleetTechnicalReadiness.ts';
type Repair=ReturnType<typeof projectFleetInternalRepair>;
type Coverage='complete'|'partial'|'unavailable';
export type OwnerFinancialEvidence={organizationId:string;payerId:string;period:TimeWindow;vehicleIds:readonly string[];
  coverage:Coverage;observedKopecks:string|null;totalKopecks:string|null;movementCount:number;
  basis:'canonical_posted_client_movements';reconciled:true};
export type OwnerOverviewInput={organizationId:string;payerId:string;asOfMs:number;period:TimeWindow|null;
  vehicles:{complete:boolean;items:readonly {vehicleId:string;label:string}[]};
  repairs:{complete:boolean;items:readonly Repair[]}|null;
  downtime:DowntimeCauseInput|null;financial:OwnerFinancialEvidence|null};
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const money=(v:unknown):v is string=>typeof v==='string'&&/^(0|-?[1-9][0-9]{0,39})$/.test(v);
const fail=():never=>{throw Error('invalid_owner_operating_overview');};
export function buildFleetOwnerOperatingOverview(i:OwnerOverviewInput){
  const {organizationId,payerId,asOfMs,period,vehicles}=i;
  if(!uuid(organizationId)||!uuid(payerId)||!uint(asOfMs)||typeof vehicles.complete!=='boolean'||vehicles.items.length>5000||
    (period!==null&&(!uint(period.fromMs)||!uint(period.toMs)||period.fromMs>=period.toMs||period.toMs>asOfMs||
    period.toMs-period.fromMs>366*86400000)))fail();
  const ids=new Set(vehicles.items.map(v=>v.vehicleId));
  if(ids.size!==vehicles.items.length||[...ids].some(v=>!uuid(v)))fail();
  const samePeriod=(p:TimeWindow)=>period!==null&&p.fromMs===period.fromMs&&p.toMs===period.toMs;
  let repairs=null;
  if(i.repairs){
    if(typeof i.repairs.complete!=='boolean'||i.repairs.items.length>20000)fail();
    const seen=new Set<string>(),activeVehicles=new Set<string>();
    let planned=0,inProgress=0,awaitingConfirmation=0,overdue=0,confirmedInPeriod=0;
    for(const r of i.repairs.items){
      const k=JSON.stringify([r.vehicleId,r.repairId]);
      if(r.organizationId!==organizationId||!ids.has(r.vehicleId)||!uuid(r.repairId)||seen.has(k)||
        !['planned','in_progress','awaiting_confirmation','confirmed','cancelled'].includes(r.state)||
        !uint(r.lastEventAtMs)||r.lastEventAtMs>asOfMs||r.roadworthinessAssessed!==false||
        r.platformOrderCreated!==false||r.financialOperationCreated!==false||
        (r.plannedEndMs!==null&&!uint(r.plannedEndMs)))fail();
      seen.add(k);
      const active=r.state==='planned'||r.state==='in_progress'||r.state==='awaiting_confirmation';
      if(r.overdue!==(active&&r.plannedEndMs!==null&&asOfMs>r.plannedEndMs))fail();
      if(active){activeVehicles.add(r.vehicleId);if(r.overdue)overdue++;}
      if(r.state==='planned')planned++;
      if(r.state==='in_progress')inProgress++;
      if(r.state==='awaiting_confirmation')awaitingConfirmation++;
      if(r.state==='confirmed'){
        if(!r.report||!uint(r.report.finishedAtMs)||!uint(r.confirmedAtMs)||
          r.report.finishedAtMs>r.confirmedAtMs||r.confirmedAtMs>asOfMs)fail();
        if(period&&r.report.finishedAtMs>=period.fromMs&&r.report.finishedAtMs<period.toMs)confirmedInPeriod++;
      }
    }
    repairs={complete:vehicles.complete&&i.repairs.complete,planned,inProgress,awaitingConfirmation,overdue,
      affectedVehicles:activeVehicles.size,confirmedInPeriod:period?confirmedInPeriod:null,cohort:'current_vehicles' as const};
  }
  let downtime=null;
  if(i.downtime){
    if(i.downtime.organizationId!==organizationId||!samePeriod(i.downtime.period))fail();
    const r=summarizeFleetDowntimeCauses(i.downtime);
    downtime={confirmedDownMs:r.confirmedDownMs,attributedMs:r.attributedMs,unclassifiedMs:r.unclassifiedMs,
      ambiguousMs:r.ambiguousMs,causeCoverageComplete:r.causeCoverageComplete,
      causes:r.items.slice(0,10),more:r.items.length>10,cohort:'historical_membership' as const};
  }
  let financial=null;
  if(i.financial){
    const f=i.financial;
    if(f.organizationId!==organizationId||f.payerId!==payerId||!samePeriod(f.period)||
      !vehicles.complete||!Array.isArray(f.vehicleIds)||f.vehicleIds.length!==ids.size||
      new Set(f.vehicleIds).size!==ids.size||f.vehicleIds.some(v=>!ids.has(v))||
      f.basis!=='canonical_posted_client_movements'||f.reconciled!==true||
      !['complete','partial','unavailable'].includes(f.coverage)||!uint(f.movementCount)||
      (f.observedKopecks!==null&&!money(f.observedKopecks))||
      (f.coverage==='complete'?(!money(f.totalKopecks)||f.totalKopecks!==f.observedKopecks):f.totalKopecks!==null)||
      (f.coverage==='unavailable'&&(f.movementCount!==0||f.observedKopecks!==null))||
      (f.movementCount===0&&f.observedKopecks!==null&&f.observedKopecks!=='0')||
      (f.movementCount>0&&f.observedKopecks===null))fail();
    financial={coverage:f.coverage,observedKopecks:f.coverage==='partial'&&f.movementCount===0?null:f.observedKopecks,
      totalKopecks:f.totalKopecks,movementCount:f.movementCount,basis:f.basis,cohort:'current_vehicles' as const};
  }
  return {organizationId,asOfMs,period,repairs,downtime,financial,roadworthinessAssessed:false as const,
    reliabilityAssessed:false as const,financialOperationCreated:false as const};
}
