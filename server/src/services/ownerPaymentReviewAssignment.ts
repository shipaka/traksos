import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';

const ACTION='owner.payment_review.assignment.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const version=/^[0-9a-f]{32}$/;
const event=/^[1-9][0-9]{0,18}$/;
const permanent="status='active' and deleted_at is null and admin_preview_until is null and 'admin'=any(roles)";
const sources={
  create:{table:'payment_create_intents',key:'payment_id'},
  capture:{table:'payment_capture_intents',key:'id'},
  cancel:{table:'payment_cancel_intents',key:'id'},
  refund:{table:'payment_refund_requests',key:'id'},
  payout:{table:'payouts',key:'id'}
} as const;
type Kind=keyof typeof sources;
export type PaymentReviewAssignmentInput={requestId:string;sourceVersion:string;expectedLastAssignmentId:string|null;assigneeId:string|null};
type Event={id:string;actorId:string|null;createdAt:Date;requestId:string;sourceVersion:string;expectedLastAssignmentId:string|null;assigneeId:string|null};
type Source={caseId:string;kind:Kind;createdAt:Date;sourceVersion:string};
const columns=`id::text as id,actor_id::text as "actorId",created_at as "createdAt",
 data->>'requestId' as "requestId",data->>'sourceVersion' as "sourceVersion",
 data->>'expectedLastAssignmentId' as "expectedLastAssignmentId",data->>'assigneeId' as "assigneeId"`;
const where='from audit_log where action=$1 and target=$2';
// Fixed internal SQL fragments; no caller-controlled SQL identifiers.
function sourceSql(kind:Kind){
  const s=sources[kind];
  if(kind==='refund')return `select 'refund_'||r.id::text as "caseId",'refund' as kind,r.created_at as "createdAt",
    md5(jsonb_build_array(r.id,extract(epoch from r.updated_at),r.status,r.provider_refund_id)::text) as "sourceVersion"
    from payment_refund_requests r where r.status='needs_review'`;
  if(kind==='payout')return `select 'payout_'||p.id::text as "caseId",'payout' as kind,p.created_at as "createdAt",
    md5(jsonb_build_array(p.id,p.status,p.provider_payout_id,p.paid_at,a.event_id)::text) as "sourceVersion"
    from payouts p
    left join lateral (select max(id)::text as event_id from audit_log
      where action='payout.unknown_status' and target=p.id::text) a on true
    where (p.status='failed' or (p.status='processing' and a.event_id is not null))`;
  return `select '${kind}_'||${s.key}::text as "caseId",'${kind}' as kind,created_at as "createdAt",
    md5(id::text||':'||extract(epoch from updated_at)::text||':'||attempts::text) as "sourceVersion"
    from ${s.table} where status='needs_review'`;
}
function parseId(id:string){
  const m=/^(create|capture|cancel|refund|payout)_(.+)$/.exec(id);
  if(!m||!uuid.test(m[2]))throw bad('invalid_review_id','Некорректный ID финансовой проверки');
  return {kind:m[1] as Kind,id:m[2]};
}
function guard(db:Db,actor:AuthUser){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Назначения финансовых проверок доступны только в PostgreSQL');
}
async function live(q:Queryable,id:string){
  return !!await q.one("select id from users where id=$1 and "+permanent+" for share",[id]);
}
async function lockSource(q:Queryable,caseId:string,write:boolean){
  const {kind,id}=parseId(caseId),s=sources[kind];
  if(!await q.one('select id from '+s.table+' where '+s.key+'=$1 for '+(write?'update':'share'),[id]))
    throw notFound('Финансовая проверка не найдена');
  const key=kind==='payout'?'p.id':kind==='refund'?'r.id':s.key;
  return q.one<Source>(sourceSql(kind)+' and '+key+'=$1',[id]);
}
async function latest(q:Queryable,id:string,v:string){
  return q.one<Event>('select '+columns+' '+where+" and data->>'sourceVersion'=$3 order by id desc limit 1",[ACTION,id,v]);
}
function project(a:Event){return {id:a.id,actorId:a.actorId,createdAt:a.createdAt,requestId:a.requestId,sourceVersion:a.sourceVersion,assigneeId:a.assigneeId};}
function validate(p:PaymentReviewAssignmentInput){
  if(!uuid.test(p.requestId)||!version.test(p.sourceVersion)||(p.expectedLastAssignmentId!==null&&!event.test(p.expectedLastAssignmentId))||
    (p.assigneeId!==null&&!uuid.test(p.assigneeId)))throw bad('invalid_assignment','Некорректное назначение');
}
export async function readPaymentReviewAssignment(db:Db,actor:AuthUser,id:string){
  guard(db,actor);parseId(id);
  return db.tx(async q=>{
    if(!await live(q,actor.id))throw forbidden();
    const s=await lockSource(q,id,false);
    const last=s?await latest(q,id,s.sourceVersion):null;
    const history=await q.query<Event>('select '+columns+' '+where+' order by id desc limit 101',[ACTION,id]);
    const effectiveAssigneeId=s&&last?.assigneeId&&await live(q,last.assigneeId)?last.assigneeId:null;
    return {caseId:id,sourceVersion:s?.sourceVersion??null,createdAt:s?.createdAt??null,
      latestAssignmentId:last?.id??null,recordedAssigneeId:last?.assigneeId??null,effectiveAssigneeId,
      routing:!s?'source_not_in_review':effectiveAssigneeId?'assigned':'admin_queue',
      history:history.slice(0,100).map(project),historyTruncated:history.length>100};
  });
}
export async function setPaymentReviewAssignment(db:Db,actor:AuthUser,id:string,input:PaymentReviewAssignmentInput){
  guard(db,actor);parseId(id);validate(input);const p={...input};
  return db.tx(async q=>{
    if(!await live(q,actor.id))throw forbidden();
    const s=await lockSource(q,id,true);
    const previous=await q.one<Event>('select '+columns+' '+where+" and data->>'requestId'=$3 order by id desc limit 1",[ACTION,id,p.requestId]);
    if(previous){
      if(previous.actorId!==actor.id||previous.sourceVersion!==p.sourceVersion||previous.assigneeId!==p.assigneeId||
        previous.expectedLastAssignmentId!==p.expectedLastAssignmentId)throw conflict('assignment_request_conflict','Ключ назначения уже использован');
      return {caseId:id,assignment:project(previous),replayed:true};
    }
    if(!s||s.sourceVersion!==p.sourceVersion)throw conflict('assignment_source_changed','Состояние финансовой проверки изменилось');
    const last=await latest(q,id,s.sourceVersion);
    if((last?.id??null)!==p.expectedLastAssignmentId)throw conflict('assignment_changed','Ответственный изменился');
    if((last?.assigneeId??null)===p.assigneeId)throw conflict('assignment_unchanged','Назначение не изменилось');
    if(p.assigneeId!==null&&!await live(q,p.assigneeId))throw conflict('assignment_ineligible','Нет действующих полномочий администратора');
    const saved=await q.one<{id:string;createdAt:Date}>(
      'insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4) returning id::text as id,created_at as "createdAt"',[actor.id,ACTION,id,p]);
    if(!saved)throw Error('Missing financial assignment receipt');
    return {caseId:id,assignment:project({...saved,actorId:actor.id,...p}),replayed:false};
  });
}
export async function readPaymentReviewQueue(db:Db,actor:AuthUser,scope:'mine'|'admin_queue'='mine',limit=100){
  guard(db,actor);
  if(scope!=='mine'&&scope!=='admin_queue')throw bad('invalid_scope','Некорректная очередь');
  if(!Number.isInteger(limit)||limit<1||limit>100)throw bad('invalid_limit','Лимит от 1 до 100');
  return db.tx(async q=>{
    if(!await live(q,actor.id))throw forbidden();
    const rows=await q.query<Source>(`
      with source as (${sourceSql('create')} union all ${sourceSql('capture')} union all ${sourceSql('cancel')} union all ${sourceSql('refund')} union all ${sourceSql('payout')})
      select s.* from source s
      left join lateral (select data->>'assigneeId' as assignee from audit_log
        where action=$1 and target=s."caseId" and data->>'sourceVersion'=s."sourceVersion"
        order by id desc limit 1) a on true
      left join users u on u.id::text=a.assignee and u.status='active' and u.deleted_at is null
        and u.admin_preview_until is null and 'admin'=any(u.roles)
      where (($2::boolean and u.id is null) or (not $2::boolean and u.id=$3::uuid))
      order by s."createdAt",s."caseId" limit $4`,[ACTION,scope==='admin_queue',actor.id,limit+1]);
    return {scope,coverage:'registered_financial_review_only' as const,
      items:rows.slice(0,limit).map(r=>({caseId:r.caseId,kind:r.kind,createdAt:r.createdAt,sourceVersion:r.sourceVersion})),truncated:rows.length>limit};
  });
}
