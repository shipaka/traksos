import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {readFleetTechnicalVehicleCohort} from './fleetTechnicalWorkspaceSqlSource.ts';
import {decodeFleetReportingUnitEvents} from './fleetReportingUnitStore.ts';
import {projectFleetReportingUnits} from '../domain/fleetReportingUnits.ts';
import {scopedReportingUnits} from '../domain/fleetScopedReportingUnits.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const request=z.object({organizationId:id,audience:z.enum(['owner','mechanic']),unitId:id.nullable().default(null)}).strict();
type Req=z.infer<typeof request>;
type Stored=Parameters<typeof decodeFleetReportingUnitEvents>[0][number];
// Group metadata requires an explicit grant, not merely vehicle read.
// Continuity verification receives ONLY the authorized vehicles and their
// current assignment records; must validate assignment ownership epoch
// even after vehicle leaves/rejoins. Unknown continuity is not positive.
export interface FleetScopedUnitAuthorization{
  read(q:Queryable,actor:AuthUser,r:Req):Promise<void>;
  verifyAssignments(q:Queryable,actor:AuthUser,r:Req,assignments:readonly {vehicleId:string;unitId:string|null;assignmentEventId:string;assignedAtMs:number}[]):Promise<readonly string[]>;
}
export class FleetScopedReportingUnitRead{
  constructor(private readonly db:Db,private readonly acl?:FleetScopedUnitAuthorization,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input);if(!p.success)throw bad('invalid_scoped_unit_request');
    const r=p.data,acl=this.acl;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      // Shared canonical #345 live cohort; NEVER substitute a unit
      // assignment, responsible membership, or cached owner_id.
      const cohort=await readFleetTechnicalVehicleCohort(q,actor,r);
      await acl.read(q,actor,r);
      const rows=await q.query<Stored>(`select sequence,event_id,actor_id,at_ms,payload from fleet_reporting_unit_events
        where organization_id=$1 order by sequence limit 20001`,[r.organizationId]);
      if(rows.length>20000)return {scope:r,status:'unavailable' as const,reason:'registry_limit' as const,view:null};
      let registry;
      try{registry=projectFleetReportingUnits(r.organizationId,decodeFleetReportingUnitEvents(rows),this.clock());}
      catch{throw conflict('invalid_scoped_unit_history');}
      const allowed=new Set(cohort.items.map(v=>v.vehicleId));
      const assignments=registry.vehicles.filter(v=>allowed.has(v.vehicleId)).map(v=>{
        const last=v.assignments[v.assignments.length-1];
        return {vehicleId:v.vehicleId,unitId:v.currentUnitId,assignmentEventId:last.eventId,assignedAtMs:last.atMs};
      });
      const verified=await acl.verifyAssignments(q,actor,r,assignments),eligible=new Set(assignments.map(a=>a.vehicleId));
      if(verified.some(v=>!eligible.has(v)))throw conflict('invalid_scoped_unit_continuity');
      let view;
      try{view=scopedReportingUnits(r.organizationId,registry,cohort.items,verified,cohort.complete);}
      catch{throw conflict('invalid_scoped_unit_snapshot');}
      // Identical missing response for nonexistent or inaccessible unit.
      if(r.unitId!==null&&!view.members.has(r.unitId))throw notFound();
      return {scope:r,status:'available' as const,reason:null,view:{
        complete:view.complete,units:r.unitId===null?view.units:view.units.filter(u=>u.unitId===r.unitId),
        vehicles:r.unitId===null?[]:view.members.get(r.unitId)!,unknownVehicleCount:r.unitId===null?view.unknown.length:null,
        unassignedVehicleCount:r.unitId===null?view.unassigned.length:null,accessGranted:false as const}};
    });
  }
}
