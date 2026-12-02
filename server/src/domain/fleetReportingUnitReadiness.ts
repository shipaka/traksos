import {fleetTechnicalReadiness,fleetVehicleReadinessTimeline,type TimeWindow,type FleetMemberWindow,type ReadinessEvidence} from './fleetTechnicalReadiness.ts';
import {reportingUnitWindows,type ReportingUnitProjection,type UnitKind} from './fleetReportingUnits.ts';
export type ReportingLevel='primary'|UnitKind;
type Bucket='unit'|'unassigned'|'unknown'|'no_matching_ancestor';
type Row={bucket:Bucket;unitId:string|null;label:string;vehicleCount:number;exposureMs:number;readyMs:number;downMs:number;unknownMs:number;conflictMs:number};
type Input={organizationId:string;period:TimeWindow;level:ReportingLevel;registry:ReportingUnitProjection;
  members:readonly FleetMemberWindow[];evidence:readonly ReadinessEvidence[]};
const fail=():never=>{throw Error('invalid_unit_readiness_snapshot');};
const add=(a:number,b:number)=>{const n=a+b;if(!Number.isSafeInteger(n)||n<0)fail();return n;};
const pct=(n:number,d:number)=>d===0?null:Math.round(n/d*10000)/100;
export function resolveReportingUnitBucket(units:ReadonlyMap<string,ReportingUnitProjection['units'][number]>,level:ReportingLevel,w:ReturnType<typeof reportingUnitWindows>[number],from:number,to:number){
    if(w.state==='unknown')return {bucket:'unknown' as const,unitId:null,label:'Принадлежность неизвестна'};
    if(w.state==='unassigned')return {bucket:'unassigned' as const,unitId:null,label:'Без подразделения'};
    let u=w.unitId===null?undefined:units.get(w.unitId);
    if(!u||u.createdAtMs>from||(u.archivedAtMs!==null&&u.archivedAtMs<to))return fail();
    let depth=0;
    while(level!=='primary'&&u.kind!==level&&u.parentId!==null){
      if(++depth>3)return fail();
      const p=units.get(u.parentId);
      if(!p||p.createdAtMs>from||(p.archivedAtMs!==null&&p.archivedAtMs<to))return fail();
      u=p;
    }
    if(level!=='primary'&&u.kind!==level)return {bucket:'no_matching_ancestor' as const,unitId:null,label:'Нет подразделения выбранного уровня'};
    return {bucket:'unit' as const,unitId:u.unitId,label:u.label};
  }

// Every exposed vehicle-millisecond goes into ONE bucket at the requested
// level. Never add child and parent totals together. Historical membership
// and transfer-aware assignment validity must be verified by the caller.
export function summarizeReportingUnitReadiness(i:Input){
  const {organizationId,period,level,registry,members,evidence}=i;
  if(registry.organizationId!==organizationId||registry.accessGranted!==false||
    !['primary','branch','base','group'].includes(level)||members.length>50000||evidence.length>100000||
    registry.units.length>2000||registry.vehicles.length>5000)fail();
  const total=fleetTechnicalReadiness(period,members,evidence);
  const units=new Map(registry.units.map(u=>[u.unitId,u]));
  if(units.size!==registry.units.length)fail();
  const byVehicle=new Map<string,FleetMemberWindow[]>(),observed=new Map<string,ReadinessEvidence[]>();
  for(const m of members){const a=byVehicle.get(m.vehicleId)??[];a.push(m);byVehicle.set(m.vehicleId,a);}
  if(byVehicle.size>5000)fail();
  for(const e of evidence){if(!byVehicle.has(e.vehicleId))fail();const a=observed.get(e.vehicleId)??[];a.push(e);observed.set(e.vehicleId,a);}
  const rows=new Map<string,{row:Row;vehicles:Set<string>}>();
  for(const [vehicleId,cohort] of byVehicle){
    const t=fleetVehicleReadinessTimeline(vehicleId,period,cohort,observed.get(vehicleId)??[]);
    const windows=reportingUnitWindows(registry,vehicleId,period.fromMs,period.toMs);
    let a=0,b=0;
    while(a<t.spans.length&&b<windows.length){
      const s=t.spans[a],w=windows[b],from=Math.max(s.fromMs,w.fromMs),to=Math.min(s.toMs,w.toMs);
      if(to>from&&s.state!=='outside_fleet'){
        const k=resolveReportingUnitBucket(units,level,w,from,to),id=JSON.stringify([k.bucket,k.unitId]),duration=to-from;
        const x=rows.get(id)??{row:{...k,vehicleCount:0,exposureMs:0,readyMs:0,downMs:0,unknownMs:0,conflictMs:0},vehicles:new Set<string>()};
        x.vehicles.add(vehicleId);x.row.exposureMs=add(x.row.exposureMs,duration);
        if(s.state==='ready')x.row.readyMs=add(x.row.readyMs,duration);
        else if(s.state==='down')x.row.downMs=add(x.row.downMs,duration);
        else {x.row.unknownMs=add(x.row.unknownMs,duration);if(s.state==='conflict')x.row.conflictMs=add(x.row.conflictMs,duration);}
        rows.set(id,x);
      }
      if(s.toMs<=w.toMs)a++;
      if(w.toMs<=s.toMs)b++;
    }
  }
  const items=[...rows.values()].map(({row,vehicles})=>({...row,vehicleCount:vehicles.size,
    readinessPct:pct(row.readyMs,row.readyMs+row.downMs),coveragePct:pct(row.readyMs+row.downMs,row.exposureMs)}))
    .sort((a,b)=>a.bucket.localeCompare(b.bucket)||String(a.unitId).localeCompare(String(b.unitId)));
  for(const k of ['exposureMs','readyMs','downMs','unknownMs','conflictMs'] as const)
    if(items.reduce((n,r)=>add(n,r[k]),0)!==total[k])fail();
  const {rows:_rows,...summary}=total;
  return {organizationId,period:{...period},level,summary,items,labelsAsOf:'current_registry' as const,
    vehicleCountsAdditive:false as const,roadworthinessAssessed:false as const};
}
