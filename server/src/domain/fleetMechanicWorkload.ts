import {projectFleetDefect,type DefectKey,type DefectEvent} from './fleetDefectLifecycle.ts';
import {projectFleetInternalRepair} from './fleetInternalRepair.ts';
import type {TimeWindow} from './fleetTechnicalReadiness.ts';
type History={key:DefectKey;events:readonly DefectEvent[]};
type Repair=ReturnType<typeof projectFleetInternalRepair>;
export type WorkloadInput={organizationId:string;period:TimeWindow;asOfMs:number;
  complete:boolean;vehicles:readonly string[];workers:readonly {workerId:string;label:string}[];
  defects:readonly History[];repairs:readonly Repair[]};
type WorkerRow={workerId:string;label:string;openDefects:number;overdueDefects:number;
  assignedDuringPeriod:number;assignmentMs:number;confirmedLaborMs:number;confirmedRepairCount:number};
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const text=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=200;
const fail=():never=>{throw Error('invalid_mechanic_workload_snapshot');};
const add=(a:number,b:number)=>{const n=a+b;if(!uint(n))fail();return n;};
const overlap=(from:number,to:number,p:TimeWindow)=>Math.max(0,Math.min(to,p.toMs)-Math.max(from,p.fromMs));
// Assignment time measures responsibility, not labor or availability.
// A worker may be responsible for several defects simultaneously.
export function summarizeFleetMechanicWorkload(input:WorkloadInput){
  const {organizationId,period,asOfMs,complete,vehicles,workers,defects,repairs}=input;
  if(!text(organizationId)||!uint(asOfMs)||!uint(period.fromMs)||!uint(period.toMs)||
    period.toMs<=period.fromMs||period.toMs>asOfMs||typeof complete!=='boolean'||
    vehicles.length>5000||workers.length>5000||defects.length>20000||repairs.length>5000)fail();
  const vehicleSet=new Set(vehicles);
  if(vehicleSet.size!==vehicles.length||vehicles.some(v=>!text(v)))fail();
  const rows=new Map<string,WorkerRow>(),assignmentKeys=new Map<string,Set<string>>(),repairKeys=new Map<string,Set<string>>();
  const laborIntervals=new Map<string,{from:number;to:number}[]>();
  for(const w of workers){
    if(!text(w.workerId)||!text(w.label)||rows.has(w.workerId))fail();
    rows.set(w.workerId,{...w,openDefects:0,overdueDefects:0,assignedDuringPeriod:0,assignmentMs:0,confirmedLaborMs:0,confirmedRepairCount:0});
    assignmentKeys.set(w.workerId,new Set());repairKeys.set(w.workerId,new Set());
  }
  let unassignedOpen=0,unlistedOpen=0,unlistedAssignmentMs=0,unlistedLaborMs=0;
  let observedOpen=0,observedOverdue=0,confirmedLaborMs=0;
  const seen=new Set<string>();
  for(const h of defects){
    const k=JSON.stringify([h.key.vehicleId,h.key.defectId]);
    if(h.key.ownerId!==organizationId||!vehicleSet.has(h.key.vehicleId)||seen.has(k)||h.events.length>1000)fail();
    seen.add(k);
    const d=projectFleetDefect(h.key,h.events,asOfMs);
    let worker:string|null=null,from=h.events[0].atMs;
    const flush=(to:number)=>{
      const duration=overlap(from,to,period);
      if(worker&&duration>0){
        const row=rows.get(worker);
        if(row){row.assignmentMs=add(row.assignmentMs,duration);assignmentKeys.get(worker)!.add(k);}
        else unlistedAssignmentMs=add(unlistedAssignmentMs,duration);
      }
      from=to;
    };
    for(const e of h.events){
      if(e.kind==='assigned'){flush(e.atMs);worker=e.responsibleId;}
      else if(e.kind==='confirmed'||e.kind==='reopened'){flush(e.atMs);worker=null;}
    }
    flush(asOfMs);
    if(d.status!=='resolved'){
      observedOpen++;if(d.overdue)observedOverdue++;
      if(!d.responsibleId)unassignedOpen++;
      else{
        const row=rows.get(d.responsibleId);
        if(row){row.openDefects++;if(d.overdue)row.overdueDefects++;}
        else unlistedOpen++;
      }
    }
  }
  seen.clear();
  for(const r of repairs){
    const k=JSON.stringify([r.vehicleId,r.repairId]);
    if(r.organizationId!==organizationId||!vehicleSet.has(r.vehicleId)||seen.has(k)||
      !uint(r.lastEventAtMs)||r.lastEventAtMs>asOfMs||r.recordType!=='internal_repair'||
      r.platformOrderCreated!==false||r.financialOperationCreated!==false||r.stockMovementCreated!==false)fail();
    seen.add(k);
    if(r.state!=='confirmed')continue;
    if(!r.report||!uint(r.confirmedAtMs)||r.confirmedAtMs>asOfMs)fail();
    for(const l of r.report.labor){
      if(!text(l.workerId)||!uint(l.fromMs)||!uint(l.toMs)||l.toMs<=l.fromMs||l.toMs>r.confirmedAtMs)fail();
      const duration=overlap(l.fromMs,l.toMs,period);
      if(!duration)continue;
      const list=laborIntervals.get(l.workerId)??[];
      list.push({from:Math.max(l.fromMs,period.fromMs),to:Math.min(l.toMs,period.toMs)});laborIntervals.set(l.workerId,list);
      confirmedLaborMs=add(confirmedLaborMs,duration);
      const row=rows.get(l.workerId);
      if(row){row.confirmedLaborMs=add(row.confirmedLaborMs,duration);repairKeys.get(l.workerId)!.add(k);}
      else unlistedLaborMs=add(unlistedLaborMs,duration);
    }
  }
  // Old/backfilled records can violate the new write gate. Refuse rather
  // than present a doubled total or silently discard confirmed work.
  for(const list of laborIntervals.values()){
    list.sort((a,b)=>a.from-b.from);
    if(list.some((x,i)=>i>0&&x.from<list[i-1].to))throw Error('conflicting_confirmed_labor');
  }
  for(const row of rows.values()){
    row.assignedDuringPeriod=assignmentKeys.get(row.workerId)!.size;
    row.confirmedRepairCount=repairKeys.get(row.workerId)!.size;
  }
  const items=[...rows.values()].sort((a,b)=>b.overdueDefects-a.overdueDefects||b.openDefects-a.openDefects||b.confirmedLaborMs-a.confirmedLaborMs||a.workerId.localeCompare(b.workerId));
  return {organizationId,period:{...period},asOfMs,complete,observedOpen,observedOverdue,unassignedOpen,unlistedOpen,
    unlistedAssignmentMs,unlistedLaborMs,confirmedLaborMs,items,
    availabilityAssessed:false as const,payrollCalculated:false as const,roadworthinessAssessed:false as const};
}
