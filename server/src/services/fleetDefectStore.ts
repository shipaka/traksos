import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { projectFleetDefect, DefectHistoryError, type DefectEvent } from '../domain/fleetDefectLifecycle.ts';

const id = z.string().uuid().transform(v => v.toLowerCase());
const note = z.string().trim().min(1).max(2000);
const deadline = z.number().int().safe().nonnegative();
const keySchema = z.object({ organizationId: id, vehicleId: id, defectId: id }).strict();
export type DefectScope = z.infer<typeof keySchema>;
const action = z.discriminatedUnion('kind', [
  z.object({ kind:z.literal('reported'),description:note,inspectionRef:id.optional() }).strict(),
  z.object({ kind:z.literal('triaged'),priority:z.enum(['routine','urgent','critical']),reason:note }).strict(),
  z.object({ kind:z.literal('assigned'),responsibleId:id,dueMs:deadline.nullable() }).strict(),
  z.object({ kind:z.literal('deferred'),dueMs:deadline,reason:note }).strict(),
  z.object({ kind:z.literal('repair_started'),repairRef:id }).strict(),
  z.object({ kind:z.literal('repair_reported'),evidenceRef:id }).strict(),
  z.object({ kind:z.literal('confirmed'),evidenceRef:id,reason:note }).strict(),
  z.object({ kind:z.literal('reopened'),reason:note }).strict(),
]);
export type DefectAction = z.infer<typeof action>;
const command = z.object({eventId:id,expectedVersion:z.number().int().min(0).max(1000),action}).strict();

// No default grant. Implement this on top of the verified #345 organization
// membership and vehicle scope, with locks in the SAME transaction. The
// write guard must also verify the referenced assignee, repair or evidence
// belongs to this exact organization and vehicle and is valid for this action.
// A technical-read grant alone is not write authorization.
export interface DefectAuthorization {
  read(q:Queryable, actor:AuthUser, scope:DefectScope):Promise<void>;
  // Explicit grant to list ALL defects of this vehicle in this organization.
  // Never infer this from a grant to read a single defect.
  listVehicle?(q:Queryable,actor:AuthUser,scope:Omit<DefectScope,'defectId'>):Promise<void>;
  write(q:Queryable, actor:AuthUser, scope:DefectScope, value:DefectAction):Promise<void>;
}
export type DefectStoredEvent={sequence:number;event_id:string;actor_id:string;at_ms:string|number;payload:unknown};
const maxEvents=1000;
const domainKey=(s:DefectScope)=>({ownerId:s.organizationId,vehicleId:s.vehicleId,defectId:s.defectId});
const equalAction=(a:DefectAction,b:DefectAction)=>JSON.stringify(a)===JSON.stringify(b);

export function decodeFleetDefectEvents(rows:DefectStoredEvent[]):DefectEvent[]{
  if(rows.length>maxEvents)throw conflict('defect_history_limit');
  return rows.map((r,index)=>{
    const payload=action.safeParse(r.payload);
    const atMs=Number(r.at_ms);
    if(!payload.success||r.sequence!==index+1||!Number.isSafeInteger(atMs)||atMs<0||
       !id.safeParse(r.event_id).success||!id.safeParse(r.actor_id).success)
      throw conflict('defect_history_invalid');
    return {...payload.data,id:r.event_id,actorId:r.actor_id,atMs};
  });
}
function project(scope:DefectScope, events:DefectEvent[], now:number){
  try{return projectFleetDefect(domainKey(scope),events,now);}
  catch(e){if(e instanceof DefectHistoryError)throw conflict(e.code);throw e;}
}
export class FleetDefectStore {
  constructor(private readonly db:Db,private readonly acl?:DefectAuthorization,
    private readonly clock:()=>number=Date.now){}
  private guard(actor:AuthUser){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    return this.acl;
  }
  private scope(input:unknown){
    const p=keySchema.safeParse(input);
    if(!p.success)throw bad('invalid_defect_scope');
    return p.data;
  }
  private async events(q:Queryable,s:DefectScope){
    return q.query<DefectStoredEvent>(`select sequence,event_id,actor_id,at_ms,payload from fleet_defect_events
      where organization_id=$1 and vehicle_id=$2 and defect_id=$3 order by sequence limit 1001`,
      [s.organizationId,s.vehicleId,s.defectId]);
  }
  async list(actor:AuthUser,input:unknown){
    const acl=this.guard(actor);
    if(!acl.listVehicle)throw forbidden();
    const p=z.object({organizationId:id,vehicleId:id,after:id.nullable().default(null),
      limit:z.number().int().min(1).max(20).default(20)}).strict().safeParse(input);
    if(!p.success)throw bad('invalid_defect_list');
    const {organizationId,vehicleId,after,limit}=p.data;
    const scope={organizationId,vehicleId};
    return this.db.tx(async q=>{
      await acl.listVehicle!(q,actor,scope);
      const rows=await q.query<{defect_id:string}>(`select defect_id from fleet_defects
        where organization_id=$1 and vehicle_id=$2 and ($3::uuid is null or defect_id>$3::uuid)
        order by defect_id limit $4 for share`,[organizationId,vehicleId,after,limit+1]);
      const page=rows.slice(0,limit),now=this.clock(),items=[];
      for(const row of page){
        const s={...scope,defectId:row.defect_id};
        await acl.read(q,actor,s);
        const events=decodeFleetDefectEvents(await this.events(q,s));
        const {history,...summary}=project(s,events,now);
        items.push({...summary,version:events.length});
      }
      return {scope,after,items,nextAfter:rows.length>limit?page[page.length-1].defect_id:null};
    });
  }
  async read(actor:AuthUser,input:unknown){
    const acl=this.guard(actor),s=this.scope(input);
    return this.db.tx(async q=>{
      await acl.read(q,actor,s);
      // Lock stream after the organization's authorization locks.
      const exists=await q.one('select defect_id from fleet_defects where organization_id=$1 and vehicle_id=$2 and defect_id=$3 for share',
        [s.organizationId,s.vehicleId,s.defectId]);
      if(!exists)throw notFound();
      const events=decodeFleetDefectEvents(await this.events(q,s));
      return {scope:s,version:events.length,defect:project(s,events,this.clock())};
    });
  }
  async append(actor:AuthUser,input:unknown,raw:unknown){
    const acl=this.guard(actor),s=this.scope(input),parsed=command.safeParse(raw);
    if(!parsed.success)throw bad('invalid_defect_command');
    const cmd=parsed.data;
    const args=[s.organizationId,s.vehicleId,s.defectId];
    return this.db.tx(async q=>{
      // Recheck both permissions on retries, even when the event already exists.
      await acl.read(q,actor,s);
      await acl.write(q,actor,s,cmd.action);
      if(cmd.action.kind==='reported'&&cmd.expectedVersion===0)
        await q.query(`insert into fleet_defects(organization_id,vehicle_id,defect_id)
          values ($1,$2,$3) on conflict do nothing`,args);
      const stream=await q.one('select defect_id from fleet_defects where organization_id=$1 and vehicle_id=$2 and defect_id=$3 for update',args);
      if(!stream)throw notFound();
      const rows=await this.events(q,s),events=decodeFleetDefectEvents(rows);
      const existing=rows.find(r=>r.event_id===cmd.eventId);
      const now=this.clock();
      if(existing){
        const previous=action.parse(existing.payload);
        if(existing.actor_id!==actor.id.toLowerCase()||!equalAction(previous,cmd.action))
          throw conflict('defect_event_id_reused');
        return {scope:s,version:events.length,replayed:true,defect:project(s,events,now)};
      }
      if(events.length!==cmd.expectedVersion)throw conflict('defect_version_changed');
      if(events.length>=maxEvents)throw conflict('defect_history_limit');
      const event:DefectEvent={...cmd.action,id:cmd.eventId,actorId:actor.id.toLowerCase(),atMs:now};
      const next=[...events,event],defect=project(s,next,now);
      await q.query(`insert into fleet_defect_events(organization_id,vehicle_id,defect_id,sequence,event_id,actor_id,at_ms,payload)
        values($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
        [...args,next.length,cmd.eventId,event.actorId,now,JSON.stringify(cmd.action)]);
      return {scope:s,version:next.length,replayed:false,defect};
    });
  }
}
