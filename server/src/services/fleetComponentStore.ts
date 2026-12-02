import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {lockFleetDemandMutation} from './fleetDemandMutationGate.ts';
import {projectFleetComponents,ComponentHistoryError,type ComponentEvent,type ComponentScope} from '../domain/fleetComponentLifecycle.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const label=z.string().trim().min(1).max(200);
const position=z.string().trim().min(1).max(120);
const ms=z.number().int().safe().nonnegative();
const scope=z.object({organizationId:id,vehicleId:id}).strict();
const common={atMs:ms,odometerKm:ms.nullable(),reason:z.string().trim().min(1).max(2000),
  evidence:z.object({sourceType:z.enum(['internal_repair','external_repair','inspection']),sourceRef:id}).strict()};
const action=z.discriminatedUnion('kind',[
  z.object({...common,kind:z.literal('registered'),component:z.object({componentId:id,kind:z.enum(['aggregate','battery','tire','other']),
    label,manufacturer:label.nullable(),article:label.nullable(),serial:label.nullable()}).strict()}).strict(),
  z.object({...common,kind:z.literal('installed'),componentId:id,position}).strict(),
  z.object({...common,kind:z.literal('removed'),componentId:id}).strict(),
  z.object({...common,kind:z.literal('repositioned'),moves:z.array(z.object({componentId:id,position}).strict()).min(1).max(32)}).strict()
]);
export type ComponentAction=z.infer<typeof action>;
const command=z.object({eventId:id,expectedVersion:z.number().int().min(0).max(10000),action}).strict();
type Row={sequence:number;event_id:string;actor_id:string;recorded_at_ms:string|number;payload:unknown};
export interface FleetComponentAuthorization{
  read(q:Queryable,actor:AuthUser,s:ComponentScope):Promise<void>;
  // Must establish exact historical vehicle scope, component identity,
  // physical work evidence, odometer provenance and allowed positions.
  // Read permission and stock issue do NOT authorize installation.
  write(q:Queryable,actor:AuthUser,s:ComponentScope,a:ComponentAction):Promise<void>;
}
export function decodeFleetComponentEvents(rows:readonly Row[]):ComponentEvent[]{
  if(rows.length>10000)throw conflict('component_history_limit');
  return rows.map((r,i)=>{
    const p=action.safeParse(r.payload),at=Number(r.recorded_at_ms);
    if(!p.success||r.sequence!==i+1||!id.safeParse(r.event_id).success||!id.safeParse(r.actor_id).success||
      !Number.isSafeInteger(at)||at<0)throw conflict('invalid_component_history');
    return {...p.data,id:r.event_id,actorId:r.actor_id,recordedAtMs:at};
  });
}
function project(s:ComponentScope,e:ComponentEvent[],now:number){
  try{return projectFleetComponents(s,e,now);}
  catch(err){if(err instanceof ComponentHistoryError)throw conflict(err.code);throw err;}
}
export class FleetComponentStore{
  constructor(private readonly db:Db,private readonly acl?:FleetComponentAuthorization,private readonly clock:()=>number=Date.now){}
  private guard(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=scope.safeParse(input);if(!p.success)throw bad('invalid_component_scope');
    return {acl:this.acl,s:p.data};
  }
  private rows(q:Queryable,s:ComponentScope){
    return q.query<Row>(`select sequence,event_id,actor_id,recorded_at_ms,payload from fleet_component_events
      where organization_id=$1 and vehicle_id=$2 order by sequence limit 10001`,[s.organizationId,s.vehicleId]);
  }
  async read(actor:AuthUser,input:unknown){
    const {acl,s}=this.guard(actor,input);
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await acl.read(q,actor,s);
      return {scope:s,history:project(s,decodeFleetComponentEvents(await this.rows(q,s)),this.clock())};
    });
  }
  async append(actor:AuthUser,input:unknown,raw:unknown){
    const {acl,s}=this.guard(actor,input),p=command.safeParse(raw);
    if(!p.success)throw bad('invalid_component_command');
    const c=p.data,params=[s.organizationId,s.vehicleId];
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,s.organizationId);
      await acl.write(q,actor,s,c.action);await acl.read(q,actor,s);
      const exists=await q.one('select vehicle_id from fleet_component_streams where organization_id=$1 and vehicle_id=$2 for update',params);
      if(!exists&&!(c.expectedVersion===0&&c.action.kind==='registered'))throw notFound();
      const rows=exists?await this.rows(q,s):[],events=decodeFleetComponentEvents(rows),now=this.clock();
      if(exists&&!rows.length)throw conflict('invalid_component_history');
      const old=rows.find(r=>r.event_id===c.eventId);
      if(old){
        if(old.actor_id!==actor.id.toLowerCase()||old.sequence!==c.expectedVersion+1||
          JSON.stringify(action.parse(old.payload))!==JSON.stringify(c.action))throw conflict('component_event_id_reused');
        return {scope:s,history:project(s,events,now),eventId:c.eventId,replayed:true};
      }
      if(events.length!==c.expectedVersion)throw conflict('component_version_changed');
      const next:ComponentEvent={...c.action,id:c.eventId,actorId:actor.id.toLowerCase(),recordedAtMs:now};
      const all=[...events,next],history=project(s,all,now);
      if(!exists)await q.query('insert into fleet_component_streams(organization_id,vehicle_id) values($1,$2)',params);
      if(c.action.kind==='registered'){
        // One physical identity per organization, even across vehicles.
        // Transfer between vehicles is intentionally not enabled yet.
        const registered=await q.one(`insert into fleet_component_identities(organization_id,component_id,vehicle_id)
          values($1,$2,$3) on conflict do nothing returning component_id`,[s.organizationId,c.action.component.componentId,s.vehicleId]);
        if(!registered)throw conflict('component_identity_already_registered');
      }
      await q.query(`insert into fleet_component_events(organization_id,vehicle_id,sequence,event_id,actor_id,recorded_at_ms,payload)
        values($1,$2,$3,$4,$5,$6,$7::jsonb)`,[...params,all.length,c.eventId,next.actorId,now,JSON.stringify(c.action)]);
      return {scope:s,history,eventId:c.eventId,replayed:false};
    });
  }
}
