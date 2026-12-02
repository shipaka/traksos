import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {lockFleetDemandMutation} from './fleetDemandMutationGate.ts';
import {projectFleetReportingUnits,ReportingUnitError,type UnitEvent,type ReportingUnitProjection} from '../domain/fleetReportingUnits.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase()),label=z.string().trim().min(1).max(120),reason=z.string().trim().min(1).max(2000);
const scope=z.object({organizationId:id}).strict();
const action=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('unit_created'),unitId:id,unitKind:z.enum(['branch','base','group']),parentId:id.nullable(),label}).strict(),
  z.object({kind:z.literal('unit_renamed'),unitId:id,label,reason}).strict(),
  z.object({kind:z.literal('unit_archived'),unitId:id,reason}).strict(),
  z.object({kind:z.literal('vehicle_assigned'),vehicleId:id,unitId:id.nullable(),reason}).strict(),
  z.object({kind:z.literal('responsible_changed'),unitId:id,membershipId:id.nullable(),reason}).strict(),
]);
export type ReportingUnitAction=z.infer<typeof action>;
const command=z.object({eventId:id,expectedVersion:z.number().int().min(0).max(20000),action}).strict();
type Row={sequence:number;event_id:string;actor_id:string;at_ms:string|number;payload:unknown};
export interface FleetReportingUnitAuthorization{
  // This endpoint returns the whole organization's reporting hierarchy and
  // history. A mechanic with only vehicle/group access must NOT use it.
  readAll(q:Queryable,actor:AuthUser,organizationId:string):Promise<void>;
  // Validate live organization owner/authorized management role, vehicle
  // ownership and membership epoch and existing technical scopes. Assigning
  // an employee must never extend their #345 vehicle ACL.
  write(q:Queryable,actor:AuthUser,organizationId:string,action:ReportingUnitAction,previous:ReportingUnitProjection):Promise<void>;
}
export function decodeFleetReportingUnitEvents(rows:readonly Row[]):UnitEvent[]{
  if(rows.length>20000)throw conflict('reporting_unit_history_limit');
  return rows.map((r,i)=>{
    const p=action.safeParse(r.payload),at=Number(r.at_ms);
    if(!p.success||r.sequence!==i+1||!id.safeParse(r.event_id).success||!id.safeParse(r.actor_id).success||
      !Number.isSafeInteger(at)||at<0)throw conflict('invalid_reporting_unit_history');
    return {...p.data,id:r.event_id,actorId:r.actor_id,atMs:at};
  });
}
function project(org:string,events:UnitEvent[],now:number){
  try{return projectFleetReportingUnits(org,events,now);}
  catch(e){if(e instanceof ReportingUnitError)throw conflict(e.code);throw e;}
}
export class FleetReportingUnitStore{
  constructor(private readonly db:Db,private readonly acl?:FleetReportingUnitAuthorization,private readonly clock:()=>number=Date.now){}
  private guard(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=scope.safeParse(input);if(!p.success)throw bad('invalid_reporting_unit_scope');
    return {acl:this.acl,s:p.data};
  }
  private rows(q:Queryable,org:string){
    return q.query<Row>(`select sequence,event_id,actor_id,at_ms,payload from fleet_reporting_unit_events
      where organization_id=$1 order by sequence limit 20001`,[org]);
  }
  // Also usable by authorized historical reports in their read-only snapshot.
  // Never invoke using a raw client-supplied scope without ACL.
  async readInTransaction(q:Queryable,actor:AuthUser,input:unknown,now:number){
    const {acl,s}=this.guard(actor,input);
    await acl.readAll(q,actor,s.organizationId);
    return project(s.organizationId,decodeFleetReportingUnitEvents(await this.rows(q,s.organizationId)),now);
  }
  async read(actor:AuthUser,input:unknown){
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      return this.readInTransaction(q,actor,input,this.clock());
    });
  }
  async append(actor:AuthUser,input:unknown,raw:unknown){
    const {acl,s}=this.guard(actor,input),p=command.safeParse(raw);
    if(!p.success)throw bad('invalid_reporting_unit_command');
    const c=p.data,org=s.organizationId;
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,org);
      await acl.readAll(q,actor,org);
      const rows=await this.rows(q,org),events=decodeFleetReportingUnitEvents(rows),now=this.clock(),previous=project(org,events,now);
      await acl.write(q,actor,org,c.action,previous);
      const old=rows.find(r=>r.event_id===c.eventId);
      if(old){
        if(old.actor_id!==actor.id.toLowerCase()||old.sequence!==c.expectedVersion+1||
          JSON.stringify(action.parse(old.payload))!==JSON.stringify(c.action))throw conflict('reporting_unit_event_reused');
        return {scope:s,registry:previous,event:events[old.sequence-1],eventId:c.eventId,replayed:true};
      }
      if(events.length!==c.expectedVersion)throw conflict('reporting_unit_version_changed');
      const next:UnitEvent={...c.action,id:c.eventId,actorId:actor.id.toLowerCase(),atMs:now};
      const registry=project(org,[...events,next],now);
      await q.query(`insert into fleet_reporting_unit_events(organization_id,sequence,event_id,actor_id,at_ms,payload)
        values($1,$2,$3,$4,$5,$6::jsonb)`,[org,registry.version,c.eventId,next.actorId,now,JSON.stringify(c.action)]);
      return {scope:s,registry,event:next,eventId:c.eventId,replayed:false};
    });
  }
}
