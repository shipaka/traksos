import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {decodeFleetDefectEvents,type DefectStoredEvent} from './fleetDefectStore.ts';
import {decodeFleetInternalRepairEvents} from './fleetInternalRepairStore.ts';
import {projectFleetInternalRepair} from '../domain/fleetInternalRepair.ts';
import {summarizeFleetMechanicWorkload} from '../domain/fleetMechanicWorkload.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const schema=z.object({organizationId:id,fromMs:z.number().int().safe().nonnegative(),toMs:z.number().int().safe().positive()}).strict()
  .refine(p=>p.toMs>p.fromMs&&p.toMs-p.fromMs<=366*86400000);
export type WorkloadRequest=z.infer<typeof schema>;
// Grant covers whole histories of exact returned vehicles AND a verified
// roster of current/historical workers for this audience. Do not infer this
// grant from current employment or technical vehicle access alone.
// complete means the entire requested organization/time cohort is covered.
export interface FleetMechanicWorkloadAuthorization{
  read(q:Queryable,actor:AuthUser,r:WorkloadRequest,asOfMs:number):Promise<{
    organizationId:string;complete:boolean;vehicleIds:readonly string[];workers:readonly {workerId:string;label:string}[]}>;
}
type Key={vehicle_id:string;defect_id:string};
type RepairKey={vehicle_id:string;repair_id:string};
type Row=DefectStoredEvent&Key;
type RepairRow=Parameters<typeof decodeFleetInternalRepairEvents>[0][number]&RepairKey;
const key=(v:string,d:string)=>JSON.stringify([v,d]);
export class FleetMechanicWorkloadReport{
  constructor(private readonly db:Db,private readonly acl?:FleetMechanicWorkloadAuthorization,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=schema.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_workload_period');
    const r=p.data,acl=this.acl;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const cohort=await acl.read(q,actor,r,now);
      if(cohort.organizationId!==r.organizationId)throw forbidden();
      const unavailable=()=>({scope:r,status:'unavailable' as const,reason:'history_limit' as const,report:null});
      if(cohort.vehicleIds.length>5000||cohort.workers.length>5000)return unavailable();
      const allowed=new Set(cohort.vehicleIds);
      if(typeof cohort.complete!=='boolean'||allowed.size!==cohort.vehicleIds.length||cohort.vehicleIds.some(v=>!id.safeParse(v).success)||
        cohort.workers.some(w=>!id.safeParse(w.workerId).success))throw conflict('invalid_workload_scope');
      const params=[r.organizationId,[...allowed]];
      const keys=await q.query<Key>(`select vehicle_id,defect_id from fleet_defects where organization_id=$1
        and vehicle_id=any($2::uuid[]) order by vehicle_id,defect_id limit 20001`,params);
      const repairKeys=await q.query<RepairKey>(`select vehicle_id,repair_id from fleet_internal_repairs where organization_id=$1
        and vehicle_id=any($2::uuid[]) order by vehicle_id,repair_id limit 5001`,params);
      if(keys.length>20000||repairKeys.length>5000)return unavailable();
      const defects=new Map<string,DefectStoredEvent[]>(),repairs=new Map<string,RepairRow[]>();
      for(const k of keys){
        const x=key(k.vehicle_id,k.defect_id);
        if(!allowed.has(k.vehicle_id)||!id.safeParse(k.defect_id).success||defects.has(x))throw conflict('invalid_workload_scope');
        defects.set(x,[]);
      }
      for(const k of repairKeys){
        const x=key(k.vehicle_id,k.repair_id);
        if(!allowed.has(k.vehicle_id)||!id.safeParse(k.repair_id).success||repairs.has(x))throw conflict('invalid_workload_scope');
        repairs.set(x,[]);
      }
      const events=await q.query<Row>(`select vehicle_id,defect_id,sequence,event_id,actor_id,at_ms,payload from fleet_defect_events
        where organization_id=$1 and vehicle_id=any($2::uuid[]) order by vehicle_id,defect_id,sequence limit 100001`,params);
      const work=await q.query<RepairRow>(`select vehicle_id,repair_id,sequence,event_id,actor_id,at_ms,payload from fleet_internal_repair_events
        where organization_id=$1 and vehicle_id=any($2::uuid[]) order by vehicle_id,repair_id,sequence limit 100001`,params);
      if(events.length>100000||work.length>100000)return unavailable();
      for(const e of events){const stream=defects.get(key(e.vehicle_id,e.defect_id));if(!stream)throw conflict('invalid_workload_scope');stream.push(e);}
      for(const e of work){const stream=repairs.get(key(e.vehicle_id,e.repair_id));if(!stream)throw conflict('invalid_workload_scope');stream.push(e);}
      try{
        const histories=keys.map(k=>({key:{ownerId:r.organizationId,vehicleId:k.vehicle_id,defectId:k.defect_id},
          events:decodeFleetDefectEvents(defects.get(key(k.vehicle_id,k.defect_id))!)}));
        const confirmed=repairKeys.map(k=>projectFleetInternalRepair({organizationId:r.organizationId,vehicleId:k.vehicle_id,repairId:k.repair_id},
          decodeFleetInternalRepairEvents(repairs.get(key(k.vehicle_id,k.repair_id))!),now));
        const report=summarizeFleetMechanicWorkload({organizationId:r.organizationId,period:{fromMs:r.fromMs,toMs:r.toMs},
          asOfMs:now,complete:cohort.complete,vehicles:cohort.vehicleIds,workers:cohort.workers,defects:histories,repairs:confirmed});
        return {scope:r,status:'available' as const,reason:null,report};
      }catch(e){if(e instanceof Error&&e.message==='conflicting_confirmed_labor')throw conflict('conflicting_confirmed_labor');throw conflict('invalid_workload_history');}
    });
  }
}
