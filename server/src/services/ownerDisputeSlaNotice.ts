import type {Db} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {evaluateDisputeSla,validateDisputeSlaPolicy,type DisputeSlaPolicy} from '../domain/ownerDisputeSla.ts';
import {readDisputeSla} from './ownerDisputeSlaRead.ts';

const ACTION='owner.dispute.sla.inbox.v1';
const KIND='owner_dispute_sla';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const titles={reminder:'Приближается срок спора',overdue:'Просрочен срок спора',
  escalation:'Спор требует внимания владельца',unassigned:'Спор без ответственного'} as const;
type Signal=keyof typeof titles;
type Row={number:number;priority:number;generation:string;openedAt:Date;effectiveAssigneeId:string|null;asOf:Date};
export type OwnerDisputeNoticePolicy={recipientId:string;sla:DisputeSlaPolicy};
function validate(db:Db,policy:OwnerDisputeNoticePolicy,caseId:string){
  if(db.driver!=='pg')throw bad('unsupported_driver','Требуется PostgreSQL');
  if(!uuid.test(caseId)||!uuid.test(policy.recipientId))throw bad('invalid_notice_scope','Некорректная область сигнала');
  validateDisputeSlaPolicy(policy.sla);
}

/** Trusted internal composition only. No HTTP caller chooses the recipient
 * or signal kind. Atomic local inbox + durable audit receipt; no SMS, push,
 * background scheduler or assertion of external delivery. */
export async function materializeDisputeSlaNotices(db:Db,policy:OwnerDisputeNoticePolicy,caseId:string){
  validate(db,policy,caseId);
  return db.tx(async q=>{
    const recipient=await q.one("select id from users where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null for share",[policy.recipientId]);
    if(!recipient)return {status:'recipient_unavailable' as const,created:0,existing:0};
    // Serializes with assignment and source resolve/reopen; re-read state
    // after acquiring the lock, not from an earlier batch candidate.
    const source=await q.one<{status:string}>("select status from mod_cases where id=$1 and kind='dispute' for update",[caseId]);
    if(source?.status!=='open')return {status:'source_not_open' as const,created:0,existing:0};
    const row=await q.one<Row>(`
      select c.number,c.priority,coalesce(g.id::text,'0') as generation,
        coalesce(g.created_at,c.created_at) as "openedAt",u.id::text as "effectiveAssigneeId",
        statement_timestamp() as "asOf"
      from mod_cases c
      left join lateral (select id,created_at from audit_log where action='mod.reopen' and target=c.id::text
        order by id desc limit 1) g on true
      left join lateral (select data->>'assigneeId' as assignee from audit_log
        where action='owner.dispute.assignment.v1' and target=c.id::text
          and data->>'generation'=coalesce(g.id::text,'0') order by id desc limit 1) a on true
      left join users u on u.id::text=a.assignee and u.status='active' and u.deleted_at is null
        and u.roles && array['admin','moderator']::text[] and u.admin_preview_until is null
      where c.id=$1 and c.kind='dispute' and c.status='open'`,[caseId]);
    if(!row)return {status:'source_not_open' as const,created:0,existing:0};
    const current=evaluateDisputeSla({caseId,generation:row.generation,priority:row.priority,
      openedAt:new Date(row.openedAt).getTime(),effectiveAssigneeId:row.effectiveAssigneeId},policy.sla,new Date(row.asOf).getTime());
    let created=0,existing=0;
    for(const signal of current.signals){
      const seen=await q.one("select id from audit_log where action=$1 and target=$2 and data->>'key'=$3 and data->>'recipientId'=$4 limit 1",
        [ACTION,caseId,signal.key,policy.recipientId]);
      if(seen){existing++;continue;}
      // Intentionally generic inbox body/data: historical notifications may
      // remain after staff role revocation. Protected source access is separate.
      const notice=await q.one<{id:string}>(
        "insert into notifications(user_id,kind,title,body,data) values($1,$2,$3,$4,$5) returning id::text as id",
        [policy.recipientId,KIND,'Рабочая очередь','Откройте рабочий раздел для проверки актуального состояния.',{}]);
      if(!notice)throw Error('Missing local notification receipt');
      await q.query("insert into audit_log(action,target,data) values($1,$2,$3)",
        [ACTION,caseId,{key:signal.key,recipientId:policy.recipientId,kind:signal.kind,generation:current.generation,
          policyVersion:current.policyVersion,notificationId:notice.id}]);
      created++;
    }
    return {status:'observed' as const,created,existing};
  });
}

/** On-demand current snapshot for a daily owner digest. Not a historical
 * daily aggregate or a count of notices sent, and never invokes delivery. */
export async function readOwnerDisputeDigest(db:Db,actor:AuthUser,policy?:DisputeSlaPolicy){
  const read=await readDisputeSla(db,actor,policy);
  if(read.coverage==='unavailable')return {coverage:read.coverage,asOf:null,policyVersion:null,counts:null,truncated:false,invalidRows:0};
  const counts={open:read.items.length,assigned:0,unassigned:0,reminder:0,overdue:0,escalation:0,unassignedGraceElapsed:0};
  for(const item of read.items){
    if(item.effectiveAssigneeId===null)counts.unassigned++;else counts.assigned++;
    if(item.overdue)counts.overdue++;
    for(const signal of item.signals){
      const kind:Signal=signal.kind;
      if(kind==='reminder')counts.reminder++;
      if(kind==='escalation')counts.escalation++;
      if(kind==='unassigned')counts.unassignedGraceElapsed++;
    }
  }
  return {coverage:read.coverage,asOf:read.asOf,policyVersion:read.policyVersion,counts,truncated:read.truncated,invalidRows:read.invalidRows};
}
