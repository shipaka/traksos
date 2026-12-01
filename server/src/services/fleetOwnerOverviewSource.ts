import type {Queryable} from '../db/index.ts';
import {conflict,forbidden,type AuthUser} from '../http/router.ts';
import type {TechnicalWorkspaceRequest} from './fleetTechnicalWorkspaceReport.ts';
import {decodeFleetInternalRepairEvents} from './fleetInternalRepairStore.ts';
import {projectFleetInternalRepair} from '../domain/fleetInternalRepair.ts';
import {buildFleetOwnerOperatingOverview,type OwnerFinancialEvidence} from '../domain/fleetOwnerOperatingOverview.ts';
import type {DowntimeCauseInput} from '../domain/fleetDowntimeCauses.ts';
type Vehicle={vehicleId:string;label:string};
type Row=Parameters<typeof decodeFleetInternalRepairEvents>[0][number]&{vehicle_id:string;repair_id:string};
export interface FleetOwnerOverviewGrants{
  // Current owner and historical rights over EVERY returned repair stream.
  repairRegistry(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,ids:readonly string[]):Promise<boolean>;
  // Must independently verify same historical cohort and observations as
  // workspace readiness, exact verified cause links. Null if unavailable.
  downtime?(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,now:number):Promise<DowntimeCauseInput|null>;
  // Use existing financial aggregate with exact payer, current cohort and
  // time window. No inference from repair status or invoice estimates.
  financial?(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,ids:readonly string[],now:number):Promise<OwnerFinancialEvidence|null>;
}
export class FleetOwnerOverviewSource{
  constructor(private readonly grants?:FleetOwnerOverviewGrants){}
  private async repairs(q:Queryable,req:TechnicalWorkspaceRequest,ids:readonly string[],complete:boolean,now:number){
    if(!ids.length)return {complete,items:[]};
    const keys=await q.query<{vehicle_id:string;repair_id:string}>(`select vehicle_id,repair_id from fleet_internal_repairs
      where organization_id=$1 and vehicle_id=any($2::uuid[]) order by vehicle_id,repair_id limit 20001`,[req.organizationId,ids]);
    if(keys.length>20000)return null;
    const k=(v:{vehicle_id:string;repair_id:string})=>JSON.stringify([v.vehicle_id,v.repair_id]);
    const streams=new Map<string,Row[]>(),allowed=new Set(ids);
    for(const v of keys){if(!allowed.has(v.vehicle_id)||streams.has(k(v)))throw conflict('invalid_owner_repair_scope');streams.set(k(v),[]);}
    const rows=await q.query<Row>(`select vehicle_id,repair_id,sequence,event_id,actor_id,at_ms,payload from fleet_internal_repair_events
      where organization_id=$1 and vehicle_id=any($2::uuid[]) order by vehicle_id,repair_id,sequence limit 100001`,[req.organizationId,ids]);
    if(rows.length>100000)return null;
    for(const r of rows){const a=streams.get(k(r));if(!a)throw conflict('invalid_owner_repair_scope');a.push(r);}
    return {complete,items:keys.map(r=>projectFleetInternalRepair({organizationId:req.organizationId,vehicleId:r.vehicle_id,repairId:r.repair_id},
      decodeFleetInternalRepairEvents(streams.get(k(r))!),now))};
  }
  // Called within the existing workspace snapshot AFTER live #345 cohort check.
  async read(q:Queryable,actor:AuthUser,req:TechnicalWorkspaceRequest,vehicles:{complete:boolean;items:readonly Vehicle[]},now:number){
    if(req.audience!=='owner'||actor.status!=='active'||actor.owner_id!==null||actor.roles.length!==1||actor.roles[0]!=='client')throw forbidden();
    if(!this.grants)return null;
    const ids=vehicles.items.map(v=>v.vehicleId);
    const repairs=await this.grants.repairRegistry(q,actor,req,ids)?await this.repairs(q,req,ids,vehicles.complete,now):null;
    const downtime=req.period&&this.grants.downtime?await this.grants.downtime(q,actor,req,now):null;
    const financial=req.period&&vehicles.complete&&this.grants.financial?await this.grants.financial(q,actor,req,ids,now):null;
    return buildFleetOwnerOperatingOverview({organizationId:req.organizationId,payerId:actor.id,asOfMs:now,period:req.period,
      vehicles,repairs,downtime,financial});
  }
}
