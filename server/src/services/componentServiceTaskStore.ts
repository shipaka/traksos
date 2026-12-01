import {validateComponentTaskOptions,selectedTaskAction} from '../domain/componentTaskOptions.ts';
import {active,lockAccounts} from './fleetOrganizationInvitations.ts';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {componentTaskKey,projectComponentServiceTask,type ComponentTaskScope,type ComponentTaskAction,type ComponentTaskEvent} from '../domain/componentServiceTask.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const ms=z.number().int().safe().nonnegative().max(8640000000000000);
const reason=z.string().trim().min(1).max(2000);
const scope=z.object({organizationId:id,vehicleId:id,componentId:id,installationEventId:id,policyRevisionId:id}).strict();
const action=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('opened'),plannedAtMs:ms.nullable()}).strict(),
  z.object({kind:z.literal('assigned'),assignee:z.object({membershipId:id,userId:id}).strict()}).strict(),
  z.object({kind:z.literal('accepted')}).strict(),
  z.object({kind:z.literal('unassigned'),reason}).strict(),
  z.object({kind:z.literal('rescheduled'),plannedAtMs:ms.nullable()}).strict(),
  z.object({kind:z.literal('completed'),evidence:z.object({kind:z.enum(['internal_repair','external_repair']),repairId:id,
    confirmationRef:id,finishedAtMs:ms}).strict()}).strict(),
  z.object({kind:z.literal('cancelled'),reason}).strict()
]);
const command=z.object({eventId:id,expectedVersion:z.number().int().min(0).max(1000),action}).strict();
type Task=ReturnType<typeof projectComponentServiceTask>;
type Row={sequence:number;event_id:string;actor_id:string;at_ms:string|number;payload:unknown};
export interface ComponentTaskAuthority{
  /** Optional server-only, currently authorized choices for exact task/version. */
  options?(q:Queryable,actor:AuthUser,scope:ComponentTaskScope,task:Task,now:number):Promise<unknown>;
  /** Check live historical scope and whether actor can read this task,
   * including exact current membership for employee access. */
  read(q:Queryable,actor:AuthUser,scope:ComponentTaskScope,task:Task|null):Promise<void>;
  /** Must serialize with #345 writers under the organization lock.
   * Open: current installation and policy; assign: authorized owner plus
   * current mechanic membership AND exact vehicle grant; accept: live
   * assignee. Reassign/unassign/cancel: authorized owner (even if old
   * membership revoked). Complete: authorized owner and canonical confirmed
   * repair evidence explicitly covering this task, never mere order closure.
   * For all other actions verify current installation/policy; stale task
   * can be cancelled but not completed without valid evidence.
   * No new permissions or external requests. */
  mutate(q:Queryable,actor:AuthUser,scope:ComponentTaskScope,previous:Task|null,action:ComponentTaskAction,now:number):Promise<void>;
}
export function decodeComponentTaskEvents(rows:readonly Row[]):ComponentTaskEvent[]{
  if(rows.length>1000)throw conflict('component_task_history_limit');
  return rows.map((r,i)=>{
    const a=action.safeParse(r.payload),e=id.safeParse(r.event_id),u=id.safeParse(r.actor_id),at=Number(r.at_ms);
    if(!a.success||!e.success||!u.success||r.sequence!==i+1||!ms.safeParse(at).success)throw conflict('invalid_component_task_history');
    return {...a.data,eventId:e.data,actorId:u.data,atMs:at};
  });
}
function project(s:ComponentTaskScope,events:ComponentTaskEvent[],now:number){
  try{return projectComponentServiceTask(s,events,now);}catch(e){throw conflict(e instanceof Error?e.message:'invalid_component_task_history');}
}
export class ComponentServiceTaskStore{
  constructor(private readonly db:Db,private readonly acl?:ComponentTaskAuthority,private readonly clock:()=>number=Date.now){}
  private guard(actor:AuthUser,input:unknown){
    if(!this.acl||this.db.driver!=='pg'||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=scope.safeParse(input);if(!p.success)throw bad('invalid_component_task_scope');
    return {s:p.data,acl:this.acl};
  }
  private args(s:ComponentTaskScope){return [s.organizationId,s.vehicleId,s.componentId,s.installationEventId,s.policyRevisionId];}
  private rows(q:Queryable,s:ComponentTaskScope){return q.query<Row>(`select sequence,event_id,actor_id,at_ms,payload
    from fleet_component_task_events where organization_id=$1 and vehicle_id=$2 and component_id=$3
      and installation_event_id=$4 and policy_revision_id=$5 order by sequence limit 1001`,this.args(s));}
  private async lock(q:Queryable,actor:AuthUser,s:ComponentTaskScope,target?:string){
    await q.query('set transaction isolation level read committed');
    const org=await q.one<{created_by:string}>('select created_by from fleet_organizations where id=$1 for update',[s.organizationId]);
    if(!org)throw notFound();
    // #345 order: organization -> vehicle -> sorted accounts. Assignment
    // target included up front; legacy vehicle transfer cannot race the write.
    if(!await q.one('select id from vehicles where id=$1 and owner_id=$2 for share',[s.vehicleId,org.created_by]))throw forbidden();
    const accounts=await lockAccounts(q,...new Set([actor.id,org.created_by,...(target?[target]:[])]));
    if(!active(accounts.get(actor.id))||!active(accounts.get(org.created_by))||(target&&!active(accounts.get(target))))throw forbidden();
  }
  async read(actor:AuthUser,input:unknown){
    const {s,acl}=this.guard(actor,input);
    return this.db.tx(async q=>{
      await this.lock(q,actor,s);
      await acl.read(q,actor,s,null);
      const events=decodeComponentTaskEvents(await this.rows(q,s));
      const task=events.length?project(s,events,this.clock()):null;
      await acl.read(q,actor,s,task);
      return {task};
    });
  }
  async options(actor:AuthUser,input:unknown){
    const {s,acl}=this.guard(actor,input);
    if(!acl.options)throw forbidden();
    return this.db.tx(async q=>{
      await this.lock(q,actor,s);await acl.read(q,actor,s,null);
      const events=decodeComponentTaskEvents(await this.rows(q,s)),now=this.clock();
      if(!events.length)throw notFound();const task=project(s,events,now);
      await acl.read(q,actor,s,task);
      return validateComponentTaskOptions(await acl.options!(q,actor,s,task,now),s,task,actor.id.toLowerCase(),now);
    });
  }
  async appendFromOptions(actor:AuthUser,input:unknown,raw:unknown){return this.append(actor,input,raw,true);}
  async append(actor:AuthUser,input:unknown,raw:unknown,requireOptions=false){
    const {s,acl}=this.guard(actor,input),p=command.safeParse(raw);
    if(!p.success)throw bad('invalid_component_task_command');
    if(requireOptions&&!acl.options)throw forbidden();
    const c=p.data,actorId=actor.id.toLowerCase();
    return this.db.tx(async q=>{
      await this.lock(q,actor,s,c.action.kind==='assigned'?c.action.assignee.userId:undefined);
      await acl.read(q,actor,s,null);
      const events=decodeComponentTaskEvents(await this.rows(q,s)),now=this.clock();
      const previous=events.length?project(s,events,now):null;
      await acl.read(q,actor,s,previous);
      const replay=events.findIndex(e=>e.eventId===c.eventId);
      if(replay>=0){
        const {eventId,actorId:oldActor,atMs,...oldAction}=events[replay];
        if(oldActor!==actorId||replay!==c.expectedVersion||JSON.stringify(action.parse(oldAction))!==JSON.stringify(c.action))
          throw conflict('component_task_event_id_reused');
        // Replay discloses only currently authorized history, no new write.
        return {key:componentTaskKey(s),task:previous!,replayed:true};
      }
      if(events.length!==c.expectedVersion)throw conflict('component_task_version_changed');
      // Trusted authorizer checks independent confirmation, exact work scope
      // and current assignee. Client evidence is only a reference.
      if(requireOptions){
        if(!previous)throw notFound();
        const options=validateComponentTaskOptions(await acl.options!(q,actor,s,previous,now),s,previous,actorId,now);
        if(!selectedTaskAction(options,c.action))throw forbidden();
      }
      await acl.mutate(q,actor,s,previous,c.action,now);
      const next:ComponentTaskEvent={...c.action,eventId:c.eventId,actorId,atMs:now};
      const task=project(s,[...events,next],now);
      await q.query(`insert into fleet_component_task_events
        (organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id,sequence,event_id,actor_id,at_ms,payload)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
        [...this.args(s),task.version,c.eventId,actorId,now,JSON.stringify(c.action)]);
      return {key:componentTaskKey(s),task,replayed:false};
    });
  }
}
