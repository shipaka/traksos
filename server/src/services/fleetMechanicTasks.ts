import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound} from '../http/router.ts';
import {ids,lockOrg,lockAccounts,owner} from './fleetOrganizationInvitations.ts';
import {withMechanicVehicleAccess,type MechanicVehicleAccess} from './fleetOrganizationVehicleScope.ts';

export const taskCreateSchema=z.object({
  requestId:z.string().uuid(),title:z.string().trim().min(1).max(160),
  instructions:z.string().trim().max(2000).default(''),
  dueOn:z.string().date().nullable().default(null)
}).strict();
export const taskActionSchema=z.object({
  requestId:z.string().uuid(),expectedVersion:z.number().int().min(1).max(10000),
  action:z.enum(['start','report','accept','return','cancel']),
  note:z.string().trim().max(1000).default('')
}).strict();
type Create=z.infer<typeof taskCreateSchema>;
type Action=z.infer<typeof taskActionSchema>;
type State='assigned'|'in_progress'|'reported_done'|'accepted'|'cancelled';
type Role='owner'|'mechanic';
type Task={id:string;title:string;instructions:string;dueOn:string|null;state:State;version:number;createdAt:string;updatedAt:string;lastNote:string};
const cols=`t.id,t.title,t.instructions,t.due_on::text as "dueOn",t.state,t.version,
  t.created_at as "createdAt",t.updated_at as "updatedAt",
  coalesce((select e.note from fleet_mechanic_task_events e where e.task_id=t.id and e.version=t.version),'') as "lastNote"`;
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const transition=(state:State,role:Role,action:Action['action']):State|null=>{
  if(role==='mechanic'){
    if(action==='start'&&state==='assigned')return 'in_progress';
    if(action==='report'&&state==='in_progress')return 'reported_done';
  }else{
    if(action==='accept'&&state==='reported_done')return 'accepted';
    if(action==='return'&&state==='reported_done')return 'in_progress';
    if(action==='cancel'&&['assigned','in_progress','reported_done'].includes(state))return 'cancelled';
  }
  return null;
};
async function oneOrg(q:Queryable,ownerId:string){
  if(!await q.one(`select o.created_by from fleet_organizations o join fleet_organization_memberships m
    on m.organization_id=o.id and m.user_id=$1 and m.member_role='owner' and m.ended_at is null
    where o.created_by=$1 group by o.created_by having count(*)=1`,[ownerId]))throw forbidden();
}
export class FleetMechanicTasks{
  constructor(private readonly db:Db){}
  private ownerAccess<T>(actor:string,org:string,scopeId:string,run:(q:Queryable,a:MechanicVehicleAccess)=>Promise<T>){
    ids(actor,org,scopeId);
    if(this.db.driver!=='pg')throw forbidden();
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      if(!await q.one('select id from fleet_organizations where id=$1 and created_by=$2',[org,actor]))throw forbidden();
      const hint=await q.one<{user_id:string;vehicle_id:string}>(`select m.user_id,s.vehicle_id
        from fleet_organization_vehicle_scopes s join fleet_organization_memberships m on m.id=s.membership_id
        where s.id=$1 and m.organization_id=$2 and s.legacy_owner_id=$3 and m.member_role='mechanic'`,[scopeId,org,actor]);
      if(!hint)throw notFound();
      return withMechanicVehicleAccess(q,hint.user_id,org,hint.vehicle_id,async(tx,a)=>{
        if(a.legacyOwnerId!==actor||a.vehicleScopeId!==scopeId)throw forbidden();
        await oneOrg(tx,actor);return run(tx,a);
      });
    });
  }
  private mechanicAccess<T>(actor:string,org:string,vehicle:string,run:(q:Queryable,a:MechanicVehicleAccess)=>Promise<T>){
    if(this.db.driver!=='pg')throw forbidden();
    return this.db.tx(q=>withMechanicVehicleAccess(q,actor,org,vehicle,async(tx,a)=>{
      await oneOrg(tx,a.legacyOwnerId);return run(tx,a);
    }));
  }
  private async list(q:Queryable,a:MechanicVehicleAccess,after:string|null){
    if(after!==null){ids(after);if(!await q.one('select id from fleet_mechanic_tasks where id=$1 and vehicle_scope_id=$2',[after,a.vehicleScopeId]))throw bad('invalid_cursor');}
    const items=await q.query<Task>(`select ${cols} from fleet_mechanic_tasks t
      where t.vehicle_scope_id=$1 and ($2::uuid is null or (t.created_at,t.id)<(
        select c.created_at,c.id from fleet_mechanic_tasks c where c.id=$2 and c.vehicle_scope_id=$1))
      order by t.created_at desc,t.id desc limit 51`,[a.vehicleScopeId,after]);
    return {scopeId:a.vehicleScopeId,items:items.slice(0,50),nextCursor:items.length>50?items[49].id:null};
  }
  // The owner archive is a projection of the owner's own original task
  // records, not a reinstatement of the vehicle or former employee's scope.
  // Never join current vehicle or employee profile data.
  private archiveAccess<T>(actor:string,org:string,run:(q:Queryable)=>Promise<T>){
    ids(actor,org);
    if(this.db.driver!=='pg')throw forbidden();
    return this.db.tx(async q=>{
      await lockOrg(q,org);
      const accounts=await lockAccounts(q,actor);
      await owner(q,org,accounts.get(actor));await oneOrg(q,actor);
      if(!await q.one('select id from fleet_organizations where id=$1 and created_by=$2',[org,actor]))throw forbidden();
      return run(q);
    });
  }
  archive(actor:string,org:string,after:string|null){
    if(after!==null)ids(after);
    return this.archiveAccess(actor,org,async q=>{
      const filter=`from fleet_mechanic_tasks t join fleet_organization_vehicle_scopes s on s.id=t.vehicle_scope_id
        join fleet_organization_memberships m on m.id=s.membership_id
        where t.created_by=$1 and s.legacy_owner_id=$1 and m.organization_id=$2 and m.member_role='mechanic'
          and (s.revoked_at is not null or s.invalidated_at is not null or m.ended_at is not null)`;
      if(after&&!await q.one('select t.id '+filter+' and t.id=$3',[actor,org,after]))throw bad('invalid_cursor');
      const items=await q.query<Task>(`select ${cols} ${filter}
        and ($3::uuid is null or (t.created_at,t.id)<(select c.created_at,c.id from fleet_mechanic_tasks c where c.id=$3))
        order by t.created_at desc,t.id desc limit 51`,[actor,org,after]);
      return {items:items.slice(0,50),nextCursor:items.length>50?items[49].id:null};
    });
  }
  private async events(q:Queryable,taskId:string,before:number|null){
    if(before!==null&&(!Number.isInteger(before)||before<1||before>10001))throw bad('invalid_cursor');
    const items=await q.query<{version:number;state:State;note:string;actorRole:Role;createdAt:string}>(`
      select e.version,e.state,e.note,case when e.actor_id=t.created_by then 'owner' else 'mechanic' end as "actorRole",
        e.created_at as "createdAt" from fleet_mechanic_task_events e join fleet_mechanic_tasks t on t.id=e.task_id
      where e.task_id=$1 and ($2::integer is null or e.version<$2) order by e.version desc limit 51`,[taskId,before]);
    return {items:items.slice(0,50),nextBefore:items.length>50?items[49].version:null};
  }
  private async scopedEvents(q:Queryable,a:MechanicVehicleAccess,taskId:string,before:number|null){
    ids(taskId);
    if(!await q.one('select id from fleet_mechanic_tasks where id=$1 and vehicle_scope_id=$2',[taskId,a.vehicleScopeId]))throw notFound();
    return this.events(q,taskId,before);
  }
  ownerEvents(actor:string,org:string,scope:string,task:string,before:number|null){
    return this.ownerAccess(actor,org,scope,(q,a)=>this.scopedEvents(q,a,task,before));
  }
  mechanicEvents(actor:string,org:string,vehicle:string,task:string,before:number|null){
    return this.mechanicAccess(actor,org,vehicle,(q,a)=>this.scopedEvents(q,a,task,before));
  }
  archiveEvents(actor:string,org:string,task:string,before:number|null){
    ids(task);
    return this.archiveAccess(actor,org,async q=>{
      if(!await q.one(`select t.id from fleet_mechanic_tasks t join fleet_organization_vehicle_scopes s on s.id=t.vehicle_scope_id
        join fleet_organization_memberships m on m.id=s.membership_id
        where t.id=$3 and t.created_by=$1 and s.legacy_owner_id=$1 and m.organization_id=$2 and m.member_role='mechanic'
          and (s.revoked_at is not null or s.invalidated_at is not null or m.ended_at is not null)`,[actor,org,task]))throw notFound();
      return this.events(q,task,before);
    });
  }
  private async receipt(q:Queryable,a:MechanicVehicleAccess,actor:string,requestId:string){
    ids(requestId);
    // Exact actor and live assignment. Missing is an unconfirmed outcome,
    // never proof of non-execution (a request may still be in flight).
    const rows=await q.query<{taskId:string;version:number;state:State}>(`
      select e.task_id as "taskId",e.version,e.state from fleet_mechanic_task_events e
      join fleet_mechanic_tasks t on t.id=e.task_id
      where t.vehicle_scope_id=$1 and e.actor_id=$2 and e.request_id=$3 order by e.task_id limit 2`,
      [a.vehicleScopeId,actor,requestId]);
    if(rows.length>1)throw conflict('ambiguous_receipt');
    const row=rows[0];return row?{requestId,scopeId:a.vehicleScopeId,confirmed:true,...row}:{requestId,scopeId:a.vehicleScopeId,confirmed:false};
  }
  ownerReceipt(actor:string,org:string,scope:string,requestId:string){
    return this.ownerAccess(actor,org,scope,(q,a)=>this.receipt(q,a,actor,requestId));
  }
  mechanicReceipt(actor:string,org:string,vehicle:string,requestId:string){
    return this.mechanicAccess(actor,org,vehicle,(q,a)=>this.receipt(q,a,actor,requestId));
  }
  ownerList(actor:string,org:string,scope:string,after:string|null){return this.ownerAccess(actor,org,scope,(q,a)=>this.list(q,a,after));}
  mechanicList(actor:string,org:string,vehicle:string,after:string|null){return this.mechanicAccess(actor,org,vehicle,(q,a)=>this.list(q,a,after));}
  create(actor:string,org:string,scope:string,raw:Create){
    const c=taskCreateSchema.parse(raw),hash=digest(c);
    return this.ownerAccess(actor,org,scope,async(q,a)=>{
      const existing=await q.one<{id:string;request_hash:string}>(`select id,request_hash from fleet_mechanic_tasks
        where vehicle_scope_id=$1 and created_by=$2 and request_id=$3`,[a.vehicleScopeId,actor,c.requestId]);
      if(existing){
        if(existing.request_hash!==hash)throw conflict('request_reused');
        return {id:existing.id,replayed:true};
      }
      const row=await q.one<{id:string}>(`insert into fleet_mechanic_tasks
        (vehicle_scope_id,created_by,request_id,request_hash,title,instructions,due_on)
        values($1,$2,$3,$4,$5,$6,$7::date) returning id`,
        [a.vehicleScopeId,actor,c.requestId,hash,c.title,c.instructions,c.dueOn]);
      if(!row)throw Error('task missing');
      await q.query(`insert into fleet_mechanic_task_events(task_id,version,actor_id,request_id,request_hash,state,note)
        values($1,1,$2,$3,$4,'assigned','')`,[row.id,actor,c.requestId,hash]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[actor,'fleet.task_created',row.id,{scopeId:a.vehicleScopeId,version:1}]);
      return {id:row.id,replayed:false};
    });
  }
  private async action(q:Queryable,a:MechanicVehicleAccess,actor:string,role:Role,taskId:string,raw:Action){
    ids(taskId);const c=taskActionSchema.parse(raw),hash=digest(c);
    if(role==='mechanic'&&!['start','report'].includes(c.action)||role==='owner'&&!['accept','return','cancel'].includes(c.action))throw forbidden();
    const row=await q.one<{id:string;state:State;version:number}>('select id,state,version from fleet_mechanic_tasks where id=$1 and vehicle_scope_id=$2 for update',[taskId,a.vehicleScopeId]);
    if(!row)throw notFound();
    const old=await q.one<{request_hash:string;state:State;version:number}>('select request_hash,state,version from fleet_mechanic_task_events where task_id=$1 and actor_id=$2 and request_id=$3',[taskId,actor,c.requestId]);
    if(old){
      if(old.request_hash!==hash)throw conflict('request_reused');
      return {id:taskId,state:old.state,version:old.version,replayed:true};
    }
    if(row.version!==c.expectedVersion||row.version>=10000)throw conflict('task_version_changed','Задание изменилось. Обновите список.');
    const state=transition(row.state,role,c.action);
    if(!state)throw conflict('task_transition_invalid','Действие недоступно в текущем статусе');
    if(['report','return','cancel'].includes(c.action)&&!c.note)throw bad('task_note_required','Укажите результат или причину');
    const version=row.version+1;
    await q.query('update fleet_mechanic_tasks set state=$2,version=$3,updated_at=clock_timestamp() where id=$1',[taskId,state,version]);
    await q.query(`insert into fleet_mechanic_task_events(task_id,version,actor_id,request_id,request_hash,state,note)
      values($1,$2,$3,$4,$5,$6,$7)`,[taskId,version,actor,c.requestId,hash,state,c.note]);
    await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[actor,'fleet.task_'+c.action,taskId,{scopeId:a.vehicleScopeId,version}]);
    return {id:taskId,state,version,replayed:false};
  }
  ownerAction(actor:string,org:string,scope:string,task:string,c:Action){return this.ownerAccess(actor,org,scope,(q,a)=>this.action(q,a,actor,'owner',task,c));}
  mechanicAction(actor:string,org:string,vehicle:string,task:string,c:Action){return this.mechanicAccess(actor,org,vehicle,(q,a)=>this.action(q,a,actor,'mechanic',task,c));}
}
