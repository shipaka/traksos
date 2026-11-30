import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';

const ACTION='owner.verification.assignment.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const version=/^[0-9a-f]{32}$/;
const event=/^[1-9][0-9]{0,18}$/;
const staff="status='active' and deleted_at is null and admin_preview_until is null";
export type VerificationAssignmentInput={requestId:string;submissionVersion:string;expectedLastAssignmentId:string|null;assigneeId:string|null};
type Assignment={id:string;actorId:string|null;createdAt:Date;requestId:string;submissionVersion:string;expectedLastAssignmentId:string|null;assigneeId:string|null};
const columns=`id::text as id,actor_id::text as "actorId",created_at as "createdAt",
 data->>'requestId' as "requestId",data->>'submissionVersion' as "submissionVersion",
 data->>'expectedLastAssignmentId' as "expectedLastAssignmentId",data->>'assigneeId' as "assigneeId"`;
const where='from audit_log where action=$1 and target=$2';
// A coordination fingerprint, not a document hash or authorization token.
// Do not include review status: accepting individual photos does not start
// a new submission. Replacement, resubmission and final decision do.
const sourceSql=`
 select p.user_id::text as "subjectId",p.kind,p.submitted_at as "submittedAt",
 md5(extract(epoch from p.submitted_at)::text||':'||coalesce(v.id::text,'0')||':'||coalesce(d.ids,'')) as "submissionVersion"
 from performer_profiles p
 left join lateral (select id from audit_log where action='performer.verify' and target=p.user_id::text order by id desc limit 1) v on true
 left join lateral (select string_agg(id::text,',' order by id) as ids from documents where user_id=p.user_id) d on true
 where p.verification='pending' and p.submitted_at is not null`;
type Source={subjectId:string;kind:string;submittedAt:Date;submissionVersion:string};
function guard(db:Db,actor:AuthUser,adminOnly:boolean){
  if(actor.status!=='active'||!(actor.roles.includes('admin')||(!adminOnly&&actor.roles.includes('moderator'))))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Назначения проверки доступны только в PostgreSQL');
}
async function live(q:Queryable,actor:AuthUser,adminOnly:boolean){
  const u=await q.one<{admin:boolean;moderator:boolean}>("select 'admin'=any(roles) as admin,'moderator'=any(roles) as moderator from users where id=$1 and "+staff+" for share",[actor.id]);
  if(!u||!(u.admin&&actor.roles.includes('admin')||!adminOnly&&u.moderator&&actor.roles.includes('moderator')))throw forbidden();
}
async function eligible(q:Queryable,id:string){
  return !!await q.one("select id from users where id=$1 and "+staff+" and roles && array['admin','moderator']::text[] for share",[id]);
}
async function lockSource(q:Queryable,id:string,write:boolean){
  if(!uuid.test(id))throw bad('invalid_subject_id','Некорректный ID исполнителя');
  if(!await q.one('select user_id from performer_profiles where user_id=$1 for '+(write?'update':'share'),[id]))throw notFound('Профиль не найден');
  return q.one<Source>(sourceSql+' and p.user_id=$1',[id]);
}
async function latest(q:Queryable,id:string,v:string){
  return q.one<Assignment>('select '+columns+' '+where+" and data->>'submissionVersion'=$3 order by id desc limit 1",[ACTION,id,v]);
}
function project(a:Assignment){
  return {id:a.id,actorId:a.actorId,createdAt:a.createdAt,requestId:a.requestId,submissionVersion:a.submissionVersion,assigneeId:a.assigneeId};
}
function validate(p:VerificationAssignmentInput){
  if(!uuid.test(p.requestId)||!version.test(p.submissionVersion)||
    (p.expectedLastAssignmentId!==null&&!event.test(p.expectedLastAssignmentId))||
    (p.assigneeId!==null&&!uuid.test(p.assigneeId)))throw bad('invalid_assignment','Некорректное назначение');
}
export async function readVerificationAssignment(db:Db,actor:AuthUser,id:string){
  guard(db,actor,true);
  return db.tx(async q=>{
    await live(q,actor,true);
    const s=await lockSource(q,id,false);
    const last=s?await latest(q,id,s.submissionVersion):null;
    const history=await q.query<Assignment>('select '+columns+' '+where+' order by id desc limit 101',[ACTION,id]);
    const effectiveAssigneeId=s&&last?.assigneeId&&last.assigneeId!==id&&await eligible(q,last.assigneeId)?last.assigneeId:null;
    return {subjectId:id,submissionVersion:s?.submissionVersion??null,submittedAt:s?.submittedAt??null,
      latestAssignmentId:last?.id??null,recordedAssigneeId:last?.assigneeId??null,effectiveAssigneeId,
      routing:!s?'source_not_pending':effectiveAssigneeId?'assigned':'admin_queue',
      history:history.slice(0,100).map(project),historyTruncated:history.length>100};
  });
}
export async function setVerificationAssignment(db:Db,actor:AuthUser,id:string,input:VerificationAssignmentInput){
  guard(db,actor,true);validate(input);const p={...input};
  return db.tx(async q=>{
    await live(q,actor,true);
    const s=await lockSource(q,id,true);
    const previous=await q.one<Assignment>('select '+columns+' '+where+" and data->>'requestId'=$3 order by id desc limit 1",[ACTION,id,p.requestId]);
    if(previous){
      if(previous.actorId!==actor.id||previous.submissionVersion!==p.submissionVersion||
        previous.assigneeId!==p.assigneeId||previous.expectedLastAssignmentId!==p.expectedLastAssignmentId)
        throw conflict('assignment_request_conflict','Ключ назначения уже использован');
      return {subjectId:id,assignment:project(previous),replayed:true};
    }
    if(!s||s.submissionVersion!==p.submissionVersion)throw conflict('assignment_source_changed','Пакет документов изменился');
    const last=await latest(q,id,s.submissionVersion);
    if((last?.id??null)!==p.expectedLastAssignmentId)throw conflict('assignment_changed','Ответственный изменился');
    if((last?.assigneeId??null)===p.assigneeId)throw conflict('assignment_unchanged','Назначение не изменилось');
    if(p.assigneeId!==null&&(p.assigneeId===id||!await eligible(q,p.assigneeId)))
      throw conflict('assignment_ineligible','Сотрудник недоступен для этой проверки');
    const saved=await q.one<{id:string;createdAt:Date}>(
      'insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4) returning id::text as id,created_at as "createdAt"',[actor.id,ACTION,id,p]);
    if(!saved)throw Error('Missing verification assignment receipt');
    return {subjectId:id,assignment:project({...saved,actorId:actor.id,...p}),replayed:false};
  });
}
export async function readVerificationStaffQueue(db:Db,actor:AuthUser,scope:'mine'|'admin_queue'='mine',limit=100){
  if(scope!=='mine'&&scope!=='admin_queue')throw bad('invalid_scope','Некорректная очередь');
  const adminOnly=scope==='admin_queue';
  guard(db,actor,adminOnly);
  if(!Number.isInteger(limit)||limit<1||limit>100)throw bad('invalid_limit','Лимит от 1 до 100');
  return db.tx(async q=>{
    await live(q,actor,adminOnly);
    const rows=await q.query<Source>(`
      with source as (${sourceSql})
      select s.* from source s
      left join lateral (select data->>'assigneeId' as assignee from audit_log
        where action=$1 and target=s."subjectId" and data->>'submissionVersion'=s."submissionVersion"
        order by id desc limit 1) a on true
      left join users u on u.id::text=a.assignee and u.id::text<>s."subjectId"
        and u.status='active' and u.deleted_at is null and u.admin_preview_until is null
        and u.roles && array['admin','moderator']::text[]
      where (($2::boolean and u.id is null) or (not $2::boolean and u.id=$3::uuid))
      order by s."submittedAt",s."subjectId" limit $4`,[ACTION,adminOnly,actor.id,limit+1]);
    return {scope,coverage:'submitted_performer_documents_only' as const,items:rows.slice(0,limit).map(r=>({
      subjectId:r.subjectId,kind:r.kind,submittedAt:r.submittedAt,submissionVersion:r.submissionVersion})),truncated:rows.length>limit};
  });
}
