import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {evidence} from './tochkaDocumentDecision.ts';

const ACTION='owner.invoice_review.assignment.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const version=/^[0-9a-f]{64}$/;
const event=/^[1-9][0-9]{0,18}$/;
const permanent="status='active' and deleted_at is null and admin_preview_until is null and 'admin'=any(roles)";
const boundaries={coverage:'partial' as const,confirmedDuplicate:false,settlementConfirmed:false,automaticResolution:false};
export type InvoiceAssignmentInput={requestId:string;evidenceVersion:string;expectedLastAssignmentId:string|null;assigneeId:string|null};
type Event={id:string;actorId:string|null;createdAt:Date;requestId:string;evidenceVersion:string;expectedLastAssignmentId:string|null;assigneeId:string|null};
const columns=`id::text as id,actor_id::text as "actorId",created_at as "createdAt",
 data->>'requestId' as "requestId",data->>'evidenceVersion' as "evidenceVersion",
 data->>'expectedLastAssignmentId' as "expectedLastAssignmentId",data->>'assigneeId' as "assigneeId"`;
const where='from audit_log where action=$1 and target=$2';
function guard(db:Db,actor:AuthUser,id?:string){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Проверка доступна только в PostgreSQL');
  if(id!==undefined&&!uuid.test(id))throw bad('invalid_payment_id','Некорректный ID платежа');
}
async function live(q:Queryable,id:string){
  return !!await q.one("select id from users where id=$1 and "+permanent+" for share",[id]);
}
async function lock(q:Queryable,id:string,write:boolean){
  if(!await q.one('select payment_id from tochka_invoice_documents where payment_id=$1 for '+(write?'update':'share'),[id]))
    throw notFound('Локальный счёт не найден');
}
async function latest(q:Queryable,id:string,v:string){
  return q.one<Event>('select '+columns+' '+where+" and data->>'evidenceVersion'=$3 order by id desc limit 1",[ACTION,id,v]);
}
function project(a:Event){return {id:a.id,actorId:a.actorId,createdAt:a.createdAt,requestId:a.requestId,evidenceVersion:a.evidenceVersion,assigneeId:a.assigneeId};}
function validate(p:InvoiceAssignmentInput){
  if(!uuid.test(p.requestId)||!version.test(p.evidenceVersion)||(p.expectedLastAssignmentId!==null&&!event.test(p.expectedLastAssignmentId))||
    (p.assigneeId!==null&&!uuid.test(p.assigneeId)))throw bad('invalid_assignment','Некорректное назначение');
}
async function currentAssignment(q:Queryable,id:string,s:Awaited<ReturnType<typeof evidence>>){
  const last=s.reasons.length&&s.evidenceVersion!==null?await latest(q,id,s.evidenceVersion):null;
  const effectiveAssigneeId=last?.assigneeId&&await live(q,last.assigneeId)?last.assigneeId:null;
  return {latestAssignmentId:last?.id??null,recordedAssigneeId:last?.assigneeId??null,effectiveAssigneeId,
    routing:!s.reasons.length?'source_not_in_review':effectiveAssigneeId?'assigned':'admin_queue'};
}
export async function readInvoiceReviewAssignment(db:Db,actor:AuthUser,id:string){
  guard(db,actor,id);
  return db.tx(async q=>{
    if(!await live(q,actor.id))throw forbidden();
    await lock(q,id,false);
    const s=await evidence(q,id),a=await currentAssignment(q,id,s);
    const history=await q.query<Event>('select '+columns+' '+where+' order by id desc limit 101',[ACTION,id]);
    return {...boundaries,...s,...a,history:history.slice(0,100).map(project),historyTruncated:history.length>100};
  });
}
export async function setInvoiceReviewAssignment(db:Db,actor:AuthUser,id:string,input:InvoiceAssignmentInput){
  guard(db,actor,id);validate(input);const p={...input};
  return db.tx(async q=>{
    if(!await live(q,actor.id))throw forbidden();
    await lock(q,id,true);
    const previous=await q.one<Event>('select '+columns+' '+where+" and data->>'requestId'=$3 order by id desc limit 1",[ACTION,id,p.requestId]);
    if(previous){
      if(previous.actorId!==actor.id||previous.evidenceVersion!==p.evidenceVersion||previous.assigneeId!==p.assigneeId||
        previous.expectedLastAssignmentId!==p.expectedLastAssignmentId)throw conflict('assignment_request_conflict','Ключ назначения уже использован');
      return {...boundaries,paymentId:id,assignment:project(previous),replayed:true};
    }
    const s=await evidence(q,id);
    if(!s.reasons.length||s.evidenceVersion===null||s.evidenceVersion!==p.evidenceVersion)
      throw conflict('assignment_source_changed','Данные проверки изменились или неполны');
    const last=await latest(q,id,p.evidenceVersion);
    if((last?.id??null)!==p.expectedLastAssignmentId)throw conflict('assignment_changed','Ответственный изменился');
    if((last?.assigneeId??null)===p.assigneeId)throw conflict('assignment_unchanged','Назначение не изменилось');
    if(p.assigneeId!==null&&!await live(q,p.assigneeId))throw conflict('assignment_ineligible','Нет действующих полномочий администратора');
    const saved=await q.one<{id:string;createdAt:Date}>(
      'insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4) returning id::text as id,created_at as "createdAt"',[actor.id,ACTION,id,p]);
    if(!saved)throw Error('Missing invoice assignment receipt');
    return {...boundaries,paymentId:id,assignment:project({...saved,actorId:actor.id,...p}),replayed:false};
  });
}
/** A bounded source-first sample, NOT a complete personal queue. The scan
 * cap applies before scope filtering; explicitly report truncation. */
export async function readInvoiceReviewAssignmentQueue(db:Db,actor:AuthUser,scope:'mine'|'admin_queue'='mine',limit=50){
  guard(db,actor);
  if(scope!=='mine'&&scope!=='admin_queue')throw bad('invalid_scope','Некорректная очередь');
  if(!Number.isInteger(limit)||limit<1||limit>50)throw bad('invalid_limit','Лимит от 1 до 50');
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read');
    if(!await live(q,actor.id))throw forbidden();
    const rows=await q.query<{paymentId:string;createdAt:Date}>(`
      select payment_id::text as "paymentId",created_at as "createdAt" from (
        select payment_id,created_at,status,count(*) over(partition by order_id,total_kopecks) as matching
        from tochka_invoice_documents
      ) d where status in ('needs_review','sending') or matching>1
      order by case when status='needs_review' then 0 when status='sending' then 1 else 2 end,
        created_at,payment_id limit $1`,[limit+1]);
    const items=[];
    for(const row of rows.slice(0,limit)){
      const s=await evidence(q,row.paymentId),a=await currentAssignment(q,row.paymentId,s);
      if(!s.reasons.length)continue;
      if(scope==='mine'?a.effectiveAssigneeId!==actor.id:a.effectiveAssigneeId!==null)continue;
      items.push({...row,...s,...a});
    }
    return {...boundaries,scope,items,sourceScanned:Math.min(rows.length,limit),sourceScanTruncated:rows.length>limit};
  });
}
