import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {taskCommand,proposeTask,advanceTask,TaskError,type TaskAccess,type TaskRevision} from '../domain/fleetTechnicalTask.ts';
import type {DefectSheetRevision} from '../domain/fleetDefectSheet.ts';

import {taskCalendarAt,taskFilter,validateTaskDay,projectMechanicTask} from '../domain/fleetTaskCalendar.ts';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const write=z.object({requestId:uuid,taskId:uuid.nullable(),expectedRevision:z.number().int().min(0).max(10000),command:taskCommand}).strict();
type Scope={actor:AuthUser;organizationId:string;vehicleId:string};
type Access=TaskAccess&{canRead:boolean;legacyOwnerId:string};
type TaskRow={snapshot:TaskRevision};
// Timezone source must be scoped to the authorized organization and must
// never derive from a browser header or implicit server timezone.
export type TaskTimeZoneSource=(q:Queryable,organizationId:string)=>Promise<string|null>;
export interface TechnicalTaskAuthorizer{
  // MUST use canonical organization ownership period and live memberships,
  // serialize writes under org/vehicle locks, validate requested target scope
  // with separate capabilities, and retain all locks through callback.
  withAccess<T>(scope:Scope,write:boolean,target:string|null|undefined,
    run:(q:Queryable,a:Access)=>Promise<T>):Promise<T>;
}
function scope(actor:AuthUser,organizationId:string,vehicleId:string):Scope{
  if(actor.status!=='active')throw forbidden();
  return {actor:{...actor,id:uuid.parse(actor.id)},organizationId:uuid.parse(organizationId),vehicleId:uuid.parse(vehicleId)};
}
function validate(s:Scope,a:Access){
  if(!a.canRead||a.actorId!==s.actor.id||a.organizationId!==s.organizationId||
    a.vehicleId!==s.vehicleId||!uuid.safeParse(a.legacyOwnerId).success)throw forbidden();
}
function visible(item:TaskRevision,a:Access){
  if(a.role!=='owner'&&(a.actorAssignment===null||item.assignment!==a.actorAssignment))throw notFound('Задача не найдена');
}
function translate(e:unknown):never{
  if(e instanceof TaskError){
    if(e.code==='forbidden')throw forbidden();
    if(e.code==='invalid_time')throw bad(e.code,'Проверьте время');
    throw conflict(e.code,'Состояние задачи изменилось');
  }
  throw e;
}

// No default production authorizer. A task is not a TrakSOS paid order,
// repair completion, roadworthiness decision, or financial authorization.
export class FleetTechnicalTasks{
  constructor(private readonly acl:TechnicalTaskAuthorizer,private readonly now=()=>new Date()){}
  private async latest(q:Queryable,a:Access,id:string){
    const row=await q.one<TaskRow>(
      'select snapshot from fleet_technical_task_revisions where task_id=$1 and organization_id=$2 and vehicle_id=$3 order by revision desc limit 1',
      [id,a.organizationId,a.vehicleId]);
    if(!row)throw notFound('Задача не найдена');
    return row.snapshot;
  }
  async mutate(actor:AuthUser,organizationId:string,vehicleId:string,raw:unknown){
    const s=scope(actor,organizationId,vehicleId),body=write.parse(raw),cmd=body.command;
    if((cmd.kind==='propose')!==(body.taskId===null)||(cmd.kind==='propose'&&body.expectedRevision!==0))
      throw bad('invalid_task_command','Проверьте команду и редакцию');
    const target=cmd.kind==='propose'||cmd.kind==='reassign'?cmd.assignment:undefined;
    const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
    return this.acl.withAccess(s,true,target,async(q,a)=>{
      validate(s,a);
      // Recheck action capability before replay too; a revoked mechanic cannot
      // use a previous request key to extract old company data.
      if(cmd.kind==='propose'&&!a.canPropose)throw forbidden();
      if(['approve','reject','close'].includes(cmd.kind)&&(a.role!=='owner'||!a.canDecide))throw forbidden();
      if(['start','report'].includes(cmd.kind)&&(a.role!=='mechanic'||!a.canExecute))throw forbidden();
      if(cmd.kind==='reassign'&&(a.role!=='owner'||!a.canReassign))throw forbidden();
      const replay=await q.one<TaskRow&{request_hash:string}>(
        'select snapshot,request_hash from fleet_technical_task_revisions where organization_id=$1 and vehicle_id=$2 and actor_id=$3 and request_id=$4',
        [a.organizationId,a.vehicleId,a.actorId,body.requestId]);
      if(replay){
        if(replay.request_hash!==hash)throw conflict('request_reused','Ключ запроса уже использован');
        visible(await this.latest(q,a,replay.snapshot.taskId),a);
        return {item:replay.snapshot,replayed:true};
      }
      const at=this.now().toISOString();
      let item:TaskRevision;
      try{
        if(cmd.kind==='propose'){
          // Source must be an actual immutable organization inspection revision.
          const source=await q.one<{snapshot:DefectSheetRevision}>(`
            select r.snapshot from fleet_defect_sheets s
            join fleet_defect_sheet_revisions r on r.sheet_id=s.id
            where s.id=$1 and r.revision=$2 and s.organization_id=$3
              and s.vehicle_id=$4 and s.owner_id=$5`,
            [cmd.sheetId,cmd.sourceRevision,a.organizationId,a.vehicleId,a.legacyOwnerId]);
          if(!source?.snapshot.observation.defects.some(d=>d.id===cmd.defectId))
            throw notFound('Исходный дефект не найден');
          item=proposeTask(randomUUID(),cmd,a,at);
          await q.query(`insert into fleet_technical_tasks(id,organization_id,vehicle_id,source_sheet_id,source_revision,source_defect_id,created_at)
            values($1,$2,$3,$4,$5,$6,$7)`,[item.taskId,a.organizationId,a.vehicleId,cmd.sheetId,cmd.sourceRevision,cmd.defectId,at]);
        }else{
          const previous=await this.latest(q,a,body.taskId!);
          visible(previous,a);
          item=advanceTask(previous,body.expectedRevision,cmd,a,at);
        }
      }catch(e){translate(e)}
      await q.query(`insert into fleet_technical_task_revisions(task_id,organization_id,vehicle_id,revision,actor_id,
        request_id,request_hash,assignment_id,status,snapshot,changed_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [item.taskId,a.organizationId,a.vehicleId,item.revision,a.actorId,body.requestId,hash,item.assignment,item.status,item,at]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [a.actorId,'fleet.technical_task.'+cmd.kind,item.taskId,{organizationId:a.organizationId,vehicleId:a.vehicleId,revision:item.revision}]);
      return {item,replayed:false};
    });
  }
  async list(actor:AuthUser,organizationId:string,vehicleId:string,rawAfter?:string){
    const s=scope(actor,organizationId,vehicleId),after=rawAfter===undefined?null:uuid.parse(rawAfter);
    return this.acl.withAccess(s,false,undefined,async(q,a)=>{
      validate(s,a);
      if(a.role==='mechanic'&&!a.actorAssignment)throw forbidden();
      // Latest state first, THEN filter assignment: no resurrecting former assignments.
      const rows=await q.query<TaskRow>(`
        select r.snapshot from fleet_technical_tasks t
        join lateral (select snapshot,assignment_id from fleet_technical_task_revisions
          where task_id=t.id order by revision desc limit 1) r on true
        where t.organization_id=$1 and t.vehicle_id=$2
          and ($3::boolean or r.assignment_id=$4::uuid)
          and ($5::uuid is null or t.id>$5::uuid)
        order by t.id limit 21`,[a.organizationId,a.vehicleId,a.role==='owner',a.actorAssignment,after]);
      const items=rows.slice(0,20).map(r=>r.snapshot);
      return {items,nextAfter:rows.length>20?items[items.length-1].taskId:null};
    });
  }
  // A deliberately narrower read surface than the owner/task history.
  // Authorization and the timezone read run in one transaction.
  async mechanicPage(actor:AuthUser,organizationId:string,vehicleId:string,
    input:{after?:string;filter?:unknown;day?:string},timeZone:TaskTimeZoneSource){
    const s=scope(actor,organizationId,vehicleId);
    const after=input.after===undefined?null:uuid.parse(input.after);
    const filter=taskFilter.parse(input.filter??'all');
    const day=input.day===undefined?null:validateTaskDay(input.day);
    return this.acl.withAccess(s,false,undefined,async(q,a)=>{
      validate(s,a);
      if(a.role!=='mechanic'||!a.actorAssignment||!uuid.safeParse(a.actorAssignment).success)throw forbidden();
      const zone=await timeZone(q,a.organizationId);
      if(!zone)throw bad('calendar_unavailable','Календарь организации не настроен');
      const calendar=taskCalendarAt(this.now(),zone);
      // Select the latest state before assignment, dates or status filtering.
      // Compare canonical ISO civil dates, not timestamps or client offsets.
      const rows=await q.query<TaskRow>(`
        with latest as (
          select t.id,r.snapshot,r.status,r.assignment_id,r.snapshot->>'dueOn' as due_on
          from fleet_technical_tasks t
          join lateral (select snapshot,status,assignment_id from fleet_technical_task_revisions
            where task_id=t.id order by revision desc limit 1) r on true
          where t.organization_id=$1 and t.vehicle_id=$2
        ), scoped as (
          select *,case
            when status='proposed' then 'awaiting_decision'
            when status='reported' then 'reported'
            when status in ('closed','rejected') then 'closed'
            when due_on is null then 'no_date'
            when due_on<$4 then 'overdue'
            when due_on=$4 then 'due_today'
            else 'scheduled' end as deadline
          from latest where assignment_id=$3
        )
        select snapshot from scoped
        where ($5='all' or ($5='active' and status in ('approved','in_progress')) or deadline=$5)
          and ($6::text is null or (status in ('approved','in_progress') and due_on=$6))
          and ($7::uuid is null or id>$7::uuid)
        order by id limit 21`,
        [a.organizationId,a.vehicleId,a.actorAssignment,calendar.today,filter,day,after]);
      const items=rows.slice(0,20).map(r=>projectMechanicTask(r.snapshot,calendar.today));
      return {...calendar,items,nextAfter:rows.length>20?items[items.length-1].taskId:null};
    });
  }
  // Full immutable decision history is restricted to the owner; a new
  // assignee cannot use history to recover other employees' records.
  async history(actor:AuthUser,organizationId:string,vehicleId:string,rawTaskId:string,before=10001){
    const s=scope(actor,organizationId,vehicleId),id=uuid.parse(rawTaskId);
    const cursor=z.number().int().min(1).max(10001).parse(before);
    return this.acl.withAccess(s,false,undefined,async(q,a)=>{
      validate(s,a);
      if(a.role!=='owner')throw forbidden();
      const latest=await this.latest(q,a,id);
      const rows=await q.query<TaskRow>(
        'select snapshot from fleet_technical_task_revisions where task_id=$1 and organization_id=$2 and vehicle_id=$3 and revision<$4 order by revision desc limit 21',
        [id,a.organizationId,a.vehicleId,cursor]);
      const items=rows.slice(0,20).map(r=>r.snapshot);
      return {latestRevision:latest.revision,items,nextBefore:rows.length>20?items[items.length-1].revision:null};
    });
  }
}
