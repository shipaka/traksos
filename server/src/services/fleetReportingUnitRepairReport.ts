import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import type {FleetReportingUnitStore} from './fleetReportingUnitStore.ts';
import type {HistoricalFleetMembership} from './fleetReadinessEvidence.ts';
import type {ReportingUnitProjection} from '../domain/fleetReportingUnits.ts';
import type {FleetMemberWindow} from '../domain/fleetTechnicalReadiness.ts';
import {decodeFleetInternalRepairEvents} from './fleetInternalRepairStore.ts';
import {projectFleetInternalRepair} from '../domain/fleetInternalRepair.ts';
import {summarizeReportingUnitRepairs} from '../domain/fleetReportingUnitRepairs.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,fromMs:z.number().int().safe().nonnegative(),toMs:z.number().int().safe().positive(),
  level:z.enum(['primary','branch','base','group'])}).strict().refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
export type UnitRepairRequest=z.infer<typeof request>;
type Key={vehicle_id:string;repair_id:string};
type Row=Parameters<typeof decodeFleetInternalRepairEvents>[0][number]&Key;
const key=(r:Key)=>JSON.stringify([r.vehicle_id,r.repair_id]);
export interface UnitRepairAuthorization{
  read(q:Queryable,actor:AuthUser,r:UnitRepairRequest):Promise<void>;
  // Must cover whole repair histories for exact returned vehicles AND
  // verify transfer-aware attribution of all relevant work/finish epochs.
  // Never authorize from group membership or current vehicle list alone.
  verifyHistory(q:Queryable,actor:AuthUser,r:UnitRepairRequest,registry:ReportingUnitProjection,members:readonly FleetMemberWindow[]):Promise<boolean>;
}
export class FleetReportingUnitRepairReport{
  constructor(private readonly db:Db,private readonly units?:FleetReportingUnitStore,
    private readonly membership?:HistoricalFleetMembership,private readonly acl?:UnitRepairAuthorization,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.units||!this.membership||!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_unit_repair_period');
    const r=p.data,units=this.units,membership=this.membership,acl=this.acl,period={fromMs:r.fromMs,toMs:r.toMs};
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read only');
      await acl.read(q,actor,r);
      const unavailable=(reason:'historical_source_unavailable'|'assignment_continuity_unavailable'|'history_limit')=>({scope:r,status:'unavailable' as const,reason,report:null});
      const m=await membership.read(q,actor,r.organizationId,period);
      if(!m)return unavailable('historical_source_unavailable');
      if(m.organizationId!==r.organizationId)throw forbidden();
      if(m.complete!==true||m.members.length>50000)return unavailable('historical_source_unavailable');
      if(m.members.some(v=>!id.safeParse(v.vehicleId).success||!Number.isSafeInteger(v.fromMs)||!Number.isSafeInteger(v.toMs)||v.fromMs<0||v.toMs<=v.fromMs))
        throw conflict('invalid_historical_membership');
      const ids=[...new Set(m.members.map(v=>v.vehicleId))];
      if(ids.length>5000)return unavailable('history_limit');
      const registry=await units.readInTransaction(q,actor,{organizationId:r.organizationId},now);
      if(registry.organizationId!==r.organizationId)throw forbidden();
      if(await acl.verifyHistory(q,actor,r,registry,m.members)!==true)return unavailable('assignment_continuity_unavailable');
      const allowed=new Set(ids),params=[r.organizationId,ids];
      const keys=ids.length?await q.query<Key>(`select vehicle_id,repair_id from fleet_internal_repairs where organization_id=$1
        and vehicle_id=any($2::uuid[]) order by vehicle_id,repair_id limit 5001`,params):[];
      if(keys.length>5000)return unavailable('history_limit');
      const streams=new Map<string,Row[]>();
      for(const k of keys){
        if(!allowed.has(k.vehicle_id)||!id.safeParse(k.repair_id).success||streams.has(key(k)))throw conflict('invalid_unit_repair_scope');
        streams.set(key(k),[]);
      }
      const rows=ids.length?await q.query<Row>(`select vehicle_id,repair_id,sequence,event_id,actor_id,at_ms,payload from fleet_internal_repair_events
        where organization_id=$1 and vehicle_id=any($2::uuid[]) order by vehicle_id,repair_id,sequence limit 100001`,params):[];
      if(rows.length>100000)return unavailable('history_limit');
      for(const e of rows){const a=streams.get(key(e));if(!a)throw conflict('invalid_unit_repair_scope');a.push(e);}
      try{
        const repairs=keys.map(k=>projectFleetInternalRepair({organizationId:r.organizationId,vehicleId:k.vehicle_id,repairId:k.repair_id},
          decodeFleetInternalRepairEvents(streams.get(key(k))!),now));
        const report=summarizeReportingUnitRepairs({organizationId:r.organizationId,period,asOfMs:now,level:r.level,registry,members:m.members,repairs,complete:true});
        return {scope:r,status:'available' as const,reason:null,report};
      }catch(e){if(e instanceof Error&&e.message==='conflicting_confirmed_labor')throw conflict('conflicting_confirmed_labor');throw conflict('invalid_unit_repair_snapshot');}
    });
  }
}
