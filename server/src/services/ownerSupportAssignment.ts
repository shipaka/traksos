import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';

const ACTION='owner.support.assignment.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const eventId=/^[1-9][0-9]{0,18}$/;
export type SupportAssignmentInput={requestId:string;expectedAssigneeId:string|null;expectedLastAssignmentId:string|null;assigneeId:string|null};
type Ticket={status:'open'|'closed';userId:string;assigneeId:string|null};
type Event={id:string;actorId:string|null;createdAt:Date;requestId:string;expectedAssigneeId:string|null;expectedLastAssignmentId:string|null;assigneeId:string|null};
const columns=`id::text as id,actor_id::text as "actorId",created_at as "createdAt",
 data->>'requestId' as "requestId",data->>'expectedAssigneeId' as "expectedAssigneeId",
 data->>'expectedLastAssignmentId' as "expectedLastAssignmentId",data->>'assigneeId' as "assigneeId"`;
const where='from audit_log where action=$1 and target=$2';
const staffFilter="status='active' and deleted_at is null and admin_preview_until is null";
function guard(db:Db,actor:AuthUser,adminOnly:boolean){
  if(actor.status!=='active'||!(actor.roles.includes('admin')||(!adminOnly&&actor.roles.includes('moderator'))))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Назначения поддержки доступны только в PostgreSQL');
}
async function live(q:Queryable,actor:AuthUser,adminOnly:boolean){
  const u=await q.one<{admin:boolean;moderator:boolean}>("select 'admin'=any(roles) as admin,'moderator'=any(roles) as moderator from users where id=$1 and "+staffFilter+" for share",[actor.id]);
  if(!u||!(u.admin&&actor.roles.includes('admin')||!adminOnly&&u.moderator&&actor.roles.includes('moderator')))throw forbidden();
}
async function eligible(q:Queryable,id:string){
  return !!await q.one("select id from users where id=$1 and "+staffFilter+" and roles && array['admin','moderator']::text[] for share",[id]);
}
async function ticket(q:Queryable,id:string,write:boolean){
  if(!uuid.test(id))throw bad('invalid_ticket_id','Некорректный ID обращения');
  const t=await q.one<Ticket>('select status,user_id::text as "userId",assignee_id::text as "assigneeId" from support_tickets where id=$1 for '+(write?'update':'share'),[id]);
  if(!t)throw notFound('Обращение не найдено');
  return t;
}
async function history(q:Queryable,id:string,limit:number){
  return q.query<Event>('select '+columns+' '+where+' order by id desc limit $3',[ACTION,id,limit]);
}
function project(e:Event){return {id:e.id,actorId:e.actorId,createdAt:e.createdAt,requestId:e.requestId,previousAssigneeId:e.expectedAssigneeId,assigneeId:e.assigneeId};}
function validate(p:SupportAssignmentInput){
  if(!uuid.test(p.requestId)||(p.expectedAssigneeId!==null&&!uuid.test(p.expectedAssigneeId))||
    (p.assigneeId!==null&&!uuid.test(p.assigneeId))||
    (p.expectedLastAssignmentId!==null&&!eventId.test(p.expectedLastAssignmentId)))
    throw bad('invalid_assignment','Некорректное назначение');
}
export async function readSupportAssignment(db:Db,actor:AuthUser,id:string){
  guard(db,actor,true);
  return db.tx(async q=>{
    const t=await ticket(q,id,false);
    await live(q,actor,true);
    const events=await history(q,id,101);
    const effectiveAssigneeId=t.status==='open'&&t.assigneeId&&t.assigneeId!==t.userId&&await eligible(q,t.assigneeId)?t.assigneeId:null;
    return {ticketId:id,status:t.status,recordedAssigneeId:t.assigneeId,effectiveAssigneeId,
      latestAssignmentId:events[0]?.id??null,routing:t.status==='closed'?'source_closed':effectiveAssigneeId?'assigned':'admin_queue',
      history:events.slice(0,100).map(project),historyTruncated:events.length>100,historyCoverage:'explicit_admin_assignments_only' as const};
  });
}
export async function setSupportAssignment(db:Db,actor:AuthUser,id:string,input:SupportAssignmentInput){
  guard(db,actor,true);validate(input);
  const p={...input};
  return db.tx(async q=>{
    // Same lock as SupportService.post and close, before user locks.
    const t=await ticket(q,id,true);
    await live(q,actor,true);
    const previous=await q.one<Event>('select '+columns+' '+where+" and data->>'requestId'=$3 order by id desc limit 1",[ACTION,id,p.requestId]);
    if(previous){
      if(previous.actorId!==actor.id||previous.assigneeId!==p.assigneeId||previous.expectedAssigneeId!==p.expectedAssigneeId||
        previous.expectedLastAssignmentId!==p.expectedLastAssignmentId)
        throw conflict('assignment_request_conflict','Ключ назначения уже использован');
      return {ticketId:id,assignment:project(previous),replayed:true};
    }
    if(t.status!=='open')throw conflict('assignment_source_closed','Обращение закрыто');
    const last=(await history(q,id,1))[0];
    if(t.assigneeId!==p.expectedAssigneeId||(last?.id??null)!==p.expectedLastAssignmentId)
      throw conflict('assignment_changed','Ответственный изменился. Обновите карточку.');
    if(p.assigneeId===t.assigneeId)throw conflict('assignment_unchanged','Назначение не изменилось');
    if(p.assigneeId!==null&&(p.assigneeId===t.userId||!await eligible(q,p.assigneeId)))
      throw conflict('assignment_ineligible','Сотрудник недоступен для этого обращения');
    // Preserve source status, reply deadlines, timestamps and message history.
    await q.query('update support_tickets set assignee_id=$2 where id=$1',[id,p.assigneeId]);
    const saved=await q.one<{id:string;createdAt:Date}>(
      'insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4) returning id::text as id,created_at as "createdAt"',
      [actor.id,ACTION,id,p]);
    if(!saved)throw Error('Missing support assignment receipt');
    return {ticketId:id,assignment:project({...saved,actorId:actor.id,...p}),replayed:false};
  });
}
type QueueRow={ticketId:string;number:number;createdAt:Date;updatedAt:Date;slaDeadlineAt:Date|null;firstStaffReplyAt:Date|null;waiting:boolean|null};
export async function readSupportStaffQueue(db:Db,actor:AuthUser,scope:'mine'|'admin_queue'='mine',limit=100){
  if(scope!=='mine'&&scope!=='admin_queue')throw bad('invalid_scope','Некорректная очередь');
  const adminOnly=scope==='admin_queue';
  guard(db,actor,adminOnly);
  if(!Number.isInteger(limit)||limit<1||limit>100)throw bad('invalid_limit','Лимит от 1 до 100');
  return db.tx(async q=>{
    await live(q,actor,adminOnly);
    const rows=await q.query<QueueRow>(`
      select t.id::text as "ticketId",t.number,t.created_at as "createdAt",t.updated_at as "updatedAt",
        t.sla_deadline_at as "slaDeadlineAt",t.first_staff_reply_at as "firstStaffReplyAt",
        (select not m.from_staff from support_messages m where m.ticket_id=t.id and m.sender_id is not null order by m.id desc limit 1) as waiting
      from support_tickets t left join users u on u.id=t.assignee_id and u.id<>t.user_id
        and u.status='active' and u.deleted_at is null and u.admin_preview_until is null
        and u.roles && array['admin','moderator']::text[]
      where t.status='open' and (($1::boolean and u.id is null) or (not $1::boolean and u.id=$2::uuid))
      order by waiting desc nulls last,t.updated_at desc,t.id limit $3`,[adminOnly,actor.id,limit+1]);
    return {scope,coverage:'registered_support_tickets_only' as const,items:rows.slice(0,limit).map(r=>({
      ticketId:r.ticketId,number:r.number,createdAt:r.createdAt,updatedAt:r.updatedAt,
      slaDeadlineAt:r.slaDeadlineAt,firstStaffReplyAt:r.firstStaffReplyAt,waiting:r.waiting})),truncated:rows.length>limit};
  });
}
