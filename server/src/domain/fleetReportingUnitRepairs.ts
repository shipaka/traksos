import {fleetVehicleReadinessTimeline,type TimeWindow,type FleetMemberWindow} from './fleetTechnicalReadiness.ts';
import {reportingUnitWindows,type ReportingUnitProjection} from './fleetReportingUnits.ts';
import {resolveReportingUnitBucket,type ReportingLevel} from './fleetReportingUnitReadiness.ts';
import type {projectFleetInternalRepair} from './fleetInternalRepair.ts';
type Repair=ReturnType<typeof projectFleetInternalRepair>;
type Bucket=ReturnType<typeof resolveReportingUnitBucket>;
type Row=Bucket&{completedCount:number;withDeadlineCount:number;lateCount:number;confirmedLaborMs:number;completionDurationMs:number;confirmationDelayMs:number};
type Input={organizationId:string;period:TimeWindow;asOfMs:number;level:ReportingLevel;registry:ReportingUnitProjection;
  members:readonly FleetMemberWindow[];repairs:readonly Repair[];complete:boolean};
const fail=():never=>{throw Error('invalid_unit_repair_snapshot');};
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const add=(a:number,b:number)=>{const n=a+b;if(!uint(n))fail();return n;};
type Segment=TimeWindow&{bucket:Bucket};
export function summarizeReportingUnitRepairs(i:Input){
  const {organizationId,period,asOfMs,level,registry,members,repairs,complete}=i;
  if(registry.organizationId!==organizationId||registry.accessGranted!==false||
    !uint(period.fromMs)||!uint(period.toMs)||!uint(asOfMs)||period.toMs<=period.fromMs||period.toMs>asOfMs||
    !['primary','branch','base','group'].includes(level)||typeof complete!=='boolean'||members.length>50000||repairs.length>5000||
    registry.units.length>2000||registry.vehicles.length>5000)fail();
  const units=new Map(registry.units.map(u=>[u.unitId,u]));
  if(units.size!==registry.units.length)fail();
  const byVehicle=new Map<string,FleetMemberWindow[]>();
  for(const m of members){
    if(!m.vehicleId||!uint(m.fromMs)||!uint(m.toMs)||m.toMs<=m.fromMs)fail();
    const list=byVehicle.get(m.vehicleId)??[];list.push(m);byVehicle.set(m.vehicleId,list);
  }
  if(byVehicle.size>5000)fail();
  const segments=new Map<string,Segment[]>();
  for(const [vehicleId,cohort] of byVehicle){
    const t=fleetVehicleReadinessTimeline(vehicleId,period,cohort,[]),w=reportingUnitWindows(registry,vehicleId,period.fromMs,period.toMs);
    let a=0,b=0;const list:Segment[]=[];
    while(a<t.spans.length&&b<w.length){
      const x=t.spans[a],y=w[b],fromMs=Math.max(x.fromMs,y.fromMs),toMs=Math.min(x.toMs,y.toMs);
      if(toMs>fromMs&&x.state!=='outside_fleet')list.push({fromMs,toMs,bucket:resolveReportingUnitBucket(units,level,y,fromMs,toMs)});
      if(x.toMs<=y.toMs)a++;if(y.toMs<=x.toMs)b++;
    }
    segments.set(vehicleId,list);
  }
  const rows=new Map<string,Row>();
  const row=(b:Bucket)=>{
    const k=JSON.stringify([b.bucket,b.unitId]);
    let r=rows.get(k);if(!r){r={...b,completedCount:0,withDeadlineCount:0,lateCount:0,confirmedLaborMs:0,completionDurationMs:0,confirmationDelayMs:0};rows.set(k,r);}
    return r;
  };
  const seen=new Set<string>(),labor=new Map<string,TimeWindow[]>();
  let completedCount=0,withDeadlineCount=0,lateCount=0,confirmedLaborMs=0,completionDurationMs=0,confirmationDelayMs=0;
  let outsideMembershipCompletedCount=0,outsideMembershipLaborMs=0;
  for(const r of repairs){
    const k=JSON.stringify([r.vehicleId,r.repairId]),list=segments.get(r.vehicleId);
    if(r.organizationId!==organizationId||!list||seen.has(k)||!uint(r.lastEventAtMs)||r.lastEventAtMs>asOfMs||
      r.recordType!=='internal_repair'||r.platformOrderCreated!==false||r.financialOperationCreated!==false||r.stockMovementCreated!==false)fail();
    seen.add(k);
    if(r.state!=='confirmed')continue;
    const p=r.report,start=r.startedAtMs,confirmed=r.confirmedAtMs;
    if(!p||!uint(start)||!uint(confirmed)||confirmed>asOfMs||!uint(p.finishedAtMs)||p.finishedAtMs<start||p.finishedAtMs>confirmed||
      (r.plannedEndMs!==null&&!uint(r.plannedEndMs))||!p.labor.length||p.labor.length>200)fail();
    // Count work by actual finish, not review date. Later confirmations
    // can revise past-period totals; asOf is explicit in the report.
    if(p.finishedAtMs>=period.fromMs&&p.finishedAtMs<period.toMs){
      const at=list.find(x=>x.fromMs<=p.finishedAtMs&&p.finishedAtMs<x.toMs);
      if(!at)outsideMembershipCompletedCount++;
      else{
        const x=row(at.bucket);x.completedCount++;completedCount++;
        const elapsed=p.finishedAtMs-start,delay=confirmed-p.finishedAtMs;
        x.completionDurationMs=add(x.completionDurationMs,elapsed);completionDurationMs=add(completionDurationMs,elapsed);
        x.confirmationDelayMs=add(x.confirmationDelayMs,delay);confirmationDelayMs=add(confirmationDelayMs,delay);
        if(r.plannedEndMs!==null){
          x.withDeadlineCount++;withDeadlineCount++;
          if(p.finishedAtMs>r.plannedEndMs){x.lateCount++;lateCount++;}
        }
      }
    }
    for(const l of p.labor){
      if(!l.workerId||!uint(l.fromMs)||!uint(l.toMs)||l.fromMs<start||l.toMs<=l.fromMs||l.toMs>p.finishedAtMs)fail();
      const from=Math.max(period.fromMs,l.fromMs),to=Math.min(period.toMs,l.toMs);
      if(to<=from)continue;
      const intervals=labor.get(l.workerId)??[];intervals.push({fromMs:from,toMs:to});labor.set(l.workerId,intervals);
      let assigned=0;
      for(const x of list){
        if(x.toMs<=from)continue;if(x.fromMs>=to)break;
        const ms=Math.min(x.toMs,to)-Math.max(x.fromMs,from);
        if(ms<=0)continue;
        const target=row(x.bucket);target.confirmedLaborMs=add(target.confirmedLaborMs,ms);assigned=add(assigned,ms);
      }
      confirmedLaborMs=add(confirmedLaborMs,assigned);
      outsideMembershipLaborMs=add(outsideMembershipLaborMs,to-from-assigned);
    }
  }
  for(const list of labor.values()){
    list.sort((a,b)=>a.fromMs-b.fromMs);
    if(list.some((x,i)=>i>0&&x.fromMs<list[i-1].toMs))throw Error('conflicting_confirmed_labor');
  }
  const summary={completedCount,withDeadlineCount,lateCount,confirmedLaborMs,completionDurationMs,confirmationDelayMs};
  const items=[...rows.values()].sort((a,b)=>b.completedCount-a.completedCount||b.confirmedLaborMs-a.confirmedLaborMs||String(a.unitId).localeCompare(String(b.unitId)));
  for(const key of Object.keys(summary) as (keyof typeof summary)[])
    if(items.reduce((n,r)=>add(n,r[key]),0)!==summary[key])fail();
  return {organizationId,period:{...period},asOfMs,level,complete,summary,items,outsideMembershipCompletedCount,outsideMembershipLaborMs,
    attribution:'vehicle_reporting_unit_not_physical_work_location' as const,completionBasis:'actual_finish_confirmed_as_of' as const,
    utilizationAssessed:false as const,payrollCalculated:false as const,roadworthinessAssessed:false as const};
}
