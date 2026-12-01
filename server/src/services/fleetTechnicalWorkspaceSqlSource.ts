import type {FleetOwnerOverviewSource} from './fleetOwnerOverviewSource.ts';
import type {ComponentPlanningQueueSource} from './componentPlanningQueueSource.ts';
import type {Queryable} from '../db/index.ts';
import {conflict,forbidden,type AuthUser} from '../http/router.ts';
import type {FleetTechnicalWorkspaceSource,TechnicalWorkspaceRequest} from './fleetTechnicalWorkspaceReport.ts';
import type {FleetReadinessEvidenceSource} from './fleetReadinessEvidence.ts';
import type {WorkspaceInput} from '../domain/fleetTechnicalWorkspace.ts';
import {decodeFleetDefectEvents,type DefectStoredEvent} from './fleetDefectStore.ts';
import {decodeFleetProcurementEvents,type ProcurementStoredEvent} from './fleetProcurementStore.ts';
import {projectFleetDefect} from '../domain/fleetDefectLifecycle.ts';
import {projectFleetProcurement} from '../domain/fleetProcurement.ts';

type Vehicle={vehicleId:string;label:string};
type Access={authorized:boolean;vehicles:Vehicle[]};
type DefectKey={vehicle_id:string;defect_id:string};
type DefectRow=DefectStoredEvent&DefectKey;
type PurchaseRow=ProcurementStoredEvent&{request_id:string};
const MAX_VEHICLES=5000,MAX_DEFECTS=20000,MAX_PURCHASES=5000,MAX_EVENTS=100000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const key=(v:DefectKey)=>JSON.stringify([v.vehicle_id,v.defect_id]);
const invalid=():never=>{throw conflict('invalid_workspace_sql_snapshot');};

// Additional technical-data grants are not implicit in #345 vehicle access.
// Grant false means unavailable, not zero. Must use the same read-only
// transaction and verify coverage of ALL listed vehicle defects. No writes.
export interface FleetTechnicalWorkspaceGrants{
  defectRegistry(q:Queryable,actor:AuthUser,request:TechnicalWorkspaceRequest,vehicleIds:readonly string[]):Promise<boolean>;
  procurementAggregate(q:Queryable,actor:AuthUser,organizationId:string):Promise<boolean>;
}

export async function readFleetTechnicalVehicleCohort(q:Queryable,actor:AuthUser,req:Pick<TechnicalWorkspaceRequest,'organizationId'|'audience'>){
    if(actor.status!=='active'||!uuid(actor.id)||!uuid(req.organizationId)||!['mechanic','owner'].includes(req.audience))throw forbidden();
    const access=await q.one<Access>(`
      with access as (
        select m.id as membership_id,o.created_by as owner_id
        from fleet_organization_memberships m
        join fleet_organizations o on o.id=m.organization_id
        join users a on a.id=m.user_id
        join users u on u.id=o.created_by
        join fleet_organization_memberships own on own.organization_id=o.id
          and own.user_id=u.id and own.member_role='owner' and own.ended_at is null
        where m.organization_id=$2 and m.user_id=$1 and m.ended_at is null
          and m.member_role=$3
          and a.status='active' and a.deleted_at is null and a.delete_requested_at is null
          and a.admin_preview_until is null and a.owner_id is null
          and (($3='owner' and a.id=o.created_by and a.roles=array['client']::text[])
            or ($3='mechanic' and a.roles in (array['client']::text[],array['driver']::text[])))
          and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
          and u.admin_preview_until is null and u.owner_id is null and u.roles=array['client']::text[]
      ), page as (
        select distinct v.id as "vehicleId",
          concat_ws(' ',v.brand,v.model,v.year::text) as label
        from access a join vehicles v on v.owner_id=a.owner_id
        where $3='owner' or exists (
          select 1 from fleet_organization_vehicle_scopes s
          where s.membership_id=a.membership_id and s.vehicle_id=v.id
            and s.legacy_owner_id=a.owner_id and s.revoked_at is null and s.invalidated_at is null
        )
        order by "vehicleId" limit $4
      )
      select exists(select 1 from access) as authorized,
        coalesce((select jsonb_agg(to_jsonb(p) order by p."vehicleId") from page p),'[]'::jsonb) as vehicles
      `,[actor.id,req.organizationId,req.audience,MAX_VEHICLES+1]);
    if(access?.authorized!==true)throw forbidden();
    if(!Array.isArray(access.vehicles)||access.vehicles.length>MAX_VEHICLES+1||
      access.vehicles.some(v=>!uuid(v.vehicleId)||typeof v.label!=='string'||!v.label.trim()||v.label.length>200)||
      new Set(access.vehicles.map(v=>v.vehicleId)).size!==access.vehicles.length)invalid();
    return {complete:access.vehicles.length<=MAX_VEHICLES,items:access.vehicles.slice(0,MAX_VEHICLES)};
  }

// Mirrors the live membership and ownership predicates of #345
// fleetOrganizationCabinet (not a fallback to owner_id or session roles).
// Replace this staged query with the shared #345 projection when it lands.
export class FleetTechnicalWorkspaceSqlSource implements FleetTechnicalWorkspaceSource{
  constructor(private readonly grants?:FleetTechnicalWorkspaceGrants,private readonly readinessSource?:FleetReadinessEvidenceSource,private readonly planningSource?:ComponentPlanningQueueSource,private readonly ownerOverviewSource?:FleetOwnerOverviewSource){}
  private async defects(q:Queryable,req:TechnicalWorkspaceRequest,vehicles:readonly Vehicle[],complete:boolean,now:number){
    const ids=vehicles.map(v=>v.vehicleId);
    if(!ids.length)return {complete,items:[]};
    const keys=await q.query<DefectKey>(`select vehicle_id,defect_id from fleet_defects
      where organization_id=$1 and vehicle_id=any($2::uuid[]) order by vehicle_id,defect_id limit $3`,
      [req.organizationId,ids,MAX_DEFECTS+1]);
    // Never cut a stream or misrepresent an oversized registry as complete.
    if(keys.length>MAX_DEFECTS)return null;
    const allowed=new Set(ids),streams=new Map<string,DefectStoredEvent[]>();
    for(const k of keys){
      if(!uuid(k.defect_id)||!allowed.has(k.vehicle_id)||streams.has(key(k)))invalid();
      streams.set(key(k),[]);
    }
    const rows=await q.query<DefectRow>(`select vehicle_id,defect_id,sequence,event_id,actor_id,at_ms,payload
      from fleet_defect_events where organization_id=$1 and vehicle_id=any($2::uuid[])
      order by vehicle_id,defect_id,sequence limit $3`,[req.organizationId,ids,MAX_EVENTS+1]);
    if(rows.length>MAX_EVENTS)return null;
    for(const r of rows){
      const stream=streams.get(key(r));if(!stream)invalid();stream!.push(r);
    }
    try{return {complete,items:keys.map(k=>projectFleetDefect(
      {ownerId:req.organizationId,vehicleId:k.vehicle_id,defectId:k.defect_id},
      decodeFleetDefectEvents(streams.get(key(k))!),now))};}
    catch{throw conflict('invalid_workspace_defect_history');}
  }
  private async purchases(q:Queryable,org:string,now:number){
    const keys=await q.query<{request_id:string}>(`select request_id from fleet_procurement_requests
      where organization_id=$1 order by request_id limit $2`,[org,MAX_PURCHASES+1]);
    if(keys.length>MAX_PURCHASES)return null;
    const streams=new Map<string,ProcurementStoredEvent[]>();
    for(const k of keys){if(!uuid(k.request_id)||streams.has(k.request_id))invalid();streams.set(k.request_id,[]);}
    const rows=await q.query<PurchaseRow>(`select request_id,sequence,event_id,actor_id,at_ms,payload
      from fleet_procurement_events where organization_id=$1 order by request_id,sequence limit $2`,[org,MAX_EVENTS+1]);
    if(rows.length>MAX_EVENTS)return null;
    for(const r of rows){const stream=streams.get(r.request_id);if(!stream)invalid();stream!.push(r);}
    try{return {complete:true,items:keys.map(k=>projectFleetProcurement({organizationId:org,requestId:k.request_id},
      decodeFleetProcurementEvents(streams.get(k.request_id)!),now))};}
    catch{throw conflict('invalid_workspace_purchase_history');}
  }
  async read(q:Queryable,actor:AuthUser,request:TechnicalWorkspaceRequest,asOfMs:number){
    if(actor.status!=='active'||!uuid(actor.id)||!uuid(request.organizationId)||
      !['mechanic','owner'].includes(request.audience)||!this.grants)throw forbidden();
    const vehicles=await readFleetTechnicalVehicleCohort(q,actor,request);
    const defects=await this.grants.defectRegistry(q,actor,request,vehicles.items.map(v=>v.vehicleId))?
      await this.defects(q,request,vehicles.items,vehicles.complete,asOfMs):null;
    const purchases=request.audience==='owner'&&await this.grants.procurementAggregate(q,actor,request.organizationId)?
      await this.purchases(q,request.organizationId,asOfMs):null;
    // Historical membership/source has its own authorization contract;
    // never synthesize exposure from the current vehicle list.
    const readiness=request.audience==='owner'&&request.period&&this.readinessSource?
      await this.readinessSource.read(q,actor,request.organizationId,request.period,asOfMs):null;
    const snapshot:WorkspaceInput={organizationId:request.organizationId,audience:request.audience,asOfMs,
      vehicles,defects,purchases,demand:null,readiness};
    const planning=this.planningSource?await this.planningSource.read(q,actor,request,vehicles,asOfMs):undefined;
    const ownerOverview=request.audience==='owner'&&this.ownerOverviewSource?await this.ownerOverviewSource.read(q,actor,request,vehicles,asOfMs):undefined;
    return {authorizedAudience:request.audience,snapshot,planning,ownerOverview};
  }
}
