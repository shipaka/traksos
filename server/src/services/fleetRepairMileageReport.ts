import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, type AuthUser } from '../http/router.ts';
import { projectFleetRepairMileage, type RepairMileageScope, type RepairMileageSnapshot } from './fleetRepairMileageEvidence.ts';

// Extension for the existing FleetCostReport request, not an independent HTTP
// endpoint. Host composition must supply a real shared request budget and
// canonical financial authority/source; there is deliberately no default.
const uuid = z.string().uuid().refine(v=>v===v.toLowerCase());
const key = z.string().min(1).max(160).refine(v=>v===v.trim());
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{
  const t=Date.parse(v+'T00:00:00Z');
  // The supported accounting dates are after Moscow's permanent UTC+03
  // transition. Do not silently apply the modern offset to older records.
  return v >= '2015-01-01' && Number.isFinite(t) && new Date(t).toISOString().slice(0,10)===v;
});
const window = z.object({from:day,toExclusive:day}).strict();
const request = z.object({
  vehicleIds:z.array(uuid).min(1).max(100).refine(v=>new Set(v).size===v.length),
  periods:z.tuple([window,window]),
}).strict().refine(r=>{
  const [a,b]=r.periods;
  const days=(p:typeof a)=>(Date.parse(p.toExclusive)-Date.parse(p.from))/86400000;
  return days(a)>0 && days(a)<=366 && days(a)===days(b) && a.toExclusive<=b.from;
});
const grant = z.object({
  payerId:uuid, revision:key,
  vehicles:z.array(z.object({vehicleId:uuid,ownershipEpoch:key}).strict()).max(100),
}).strict().refine(g=>new Set(g.vehicles.map(v=>v.vehicleId)).size===g.vehicles.length);
type Grant=z.infer<typeof grant>;
export type FleetRepairMileageRequest=z.infer<typeof request>;
type Period=RepairMileageScope['period'];
type PeriodContext=Readonly<{payerId:string;vehicleIds:readonly string[];period:Readonly<Period>}>;
export type MileageAuthority=(q:Queryable,actor:AuthUser,context:PeriodContext)=>Promise<unknown>;
export type MileageSource=(q:Queryable,scope:Readonly<RepairMileageScope>)=>Promise<unknown>;

const ownerEligible=(a:AuthUser)=>uuid.safeParse(a.id).success&&a.status==='active'&&
  a.owner_id===null&&a.roles.includes('client')&&!a.roles.includes('driver');
const utc=(d:string)=>new Date(d+'T00:00:00+03:00').toISOString();
const fingerprint=(g:Grant)=>JSON.stringify([g.payerId,g.revision,
  [...g.vehicles].sort((a,b)=>a.vehicleId.localeCompare(b.vehicleId))]);

export class FleetRepairMileageReport {
  constructor(private readonly db:Db,private readonly authority:MileageAuthority,
    private readonly source:MileageSource,private readonly clock:()=>number=Date.now){}

  private async grants(q:Queryable,actor:AuthUser,r:FleetRepairMileageRequest,periods:readonly Period[]){
    const owner=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
      and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[actor.id]);
    if(owner?.id!==actor.id)throw forbidden();
    const rows=await q.query<{id:string}>(`select id from vehicles where owner_id=$1
      and id=any($2::uuid[])`,[actor.id,r.vehicleIds]);
    const ids=new Set(rows.map(v=>v.id));
    if(rows.length!==r.vehicleIds.length || ids.size!==r.vehicleIds.length ||
       r.vehicleIds.some(v=>!ids.has(v)))throw forbidden();
    const grants:Grant[]=[];
    for(const period of periods){
      const ctx:PeriodContext=Object.freeze({payerId:actor.id,
        vehicleIds:Object.freeze([...r.vehicleIds]),period:Object.freeze({...period})});
      const g=grant.safeParse(await this.authority(q,actor,ctx));
      if(!g.success||g.data.payerId!==actor.id||g.data.vehicles.length!==ids.size||
        g.data.vehicles.some(v=>!ids.has(v.vehicleId)))throw forbidden();
      // Same selected vehicles in both periods; the authoritative epoch and
      // revision may differ, but each must cover its entire historical window.
      grants.push(g.data);
    }
    return grants;
  }

  async read(actor:AuthUser,input:unknown){
    if(this.db.driver!=='pg'||!ownerEligible(actor))throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||Math.abs(now)>8640000000000000)
      throw bad('invalid_repair_mileage_period','Проверьте периоды и машины');
    const r=p.data,asOf=new Date(now).toISOString();
    const periods=r.periods.map(p=>({from:utc(p.from),to:utc(p.toExclusive)}));
    if(periods.some(p=>Date.parse(p.to)>now))throw bad('invalid_repair_mileage_period','Период ещё не завершён');
    const result=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const grants=await this.grants(q,actor,r,periods);
      const reports:ReturnType<typeof projectFleetRepairMileage>[]=[];
      const lines=new Set<string>();
      for(let i=0;i<periods.length;i++){
        const scope:RepairMileageScope={payerId:actor.id,period:{...periods[i]},asOf,
          vehicles:grants[i].vehicles.map(v=>({...v}))};
        Object.freeze(scope.period);
        scope.vehicles.forEach(v=>Object.freeze(v));
        Object.freeze(scope.vehicles);
        Object.freeze(scope);
        const raw=await this.source(q,scope);
        const report=projectFleetRepairMileage(scope,raw);
        // Projection has strictly validated raw. A canonical financial line
        // belongs to one attribution window; reject aliases across windows.
        for(const a of (raw as RepairMileageSnapshot).allocations){
          if(lines.has(a.canonicalLineId))throw Error('duplicate_repair_mileage_period_allocation');
          lines.add(a.canonicalLineId);
        }
        reports.push(report);
      }
      return {grants,reports};
    });
    const current=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      return this.grants(q,actor,r,periods);
    });
    if(current.some((g,i)=>fingerprint(g)!==fingerprint(result.grants[i])))
      throw conflict('repair_mileage_scope_changed','Область доступа изменилась. Повторите запрос.');
    return {ownerId:actor.id,asOf,currency:'RUB' as const,periods:r.periods.map((calendar,i)=>({
      calendar:{...calendar},report:result.reports[i],
    }))};
  }
}
