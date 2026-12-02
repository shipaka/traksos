import type {Db,Queryable} from '../db/index.ts';
import type {AttentionRecord} from '../domain/ownerAttention.ts';
import {validIncidentRecoveryTriage,readIncidentRecoveryTriageLocked,
  type IncidentRecoveryTriagePolicy,type IncidentRecoveryTriageIdentity,
  type IncidentRecoveryTriageRef,type IncidentRecoveryTriageView} from './incidentRecoveryTriage.ts';

const ACTION='owner.incident.recovery_escalation.v1';
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799999;
type Level='overdue'|'critical';
type PriorityPolicy={criticalAfterMs:number};
type Policy=PriorityPolicy&{
  protectedBatchNotices?:true;
  persistNoticeLocked?:(q:Queryable,i:IncidentRecoveryTriageIdentity,r:IncidentRecoveryTriageRef,level:Level,recipient:string,dueAtMs:number)=>Promise<'notified'|'already_notified'|'unavailable'>;
  enabled:boolean;triage:IncidentRecoveryTriagePolicy;
  authorizeNoticeLocked:(q:Queryable,identity:IncidentRecoveryTriageIdentity,ref:IncidentRecoveryTriageRef,
    level:Level,recipientId:string)=>Promise<boolean>;
};
type Result={status:'unavailable'|'stale'|'not_due'|'already_notified'|'uncertain'}|
  {status:'notified';level:Level};
const validPriority=(p:PriorityPolicy)=>Number.isSafeInteger(p.criticalAfterMs)&&
  p.criticalAfterMs>=60000&&p.criticalAfterMs<=7*86400000;
function levelAt(v:IncidentRecoveryTriageView,p:PriorityPolicy,now:number):Level|null{
  if(!validPriority(p)||!time(now)||!time(v.dueAtMs)||!time(v.consumedAtMs)||
    now<v.consumedAtMs||v.dueAtMs<=v.consumedAtMs||now<=v.dueAtMs)return null;
  return now-v.dueAtMs>=p.criticalAfterMs?'critical':'overdue';
}

/** Enrich the SAME canonical manual_intervention record. Caller must obtain
 * the record and triage from a consistent authorized source observation;
 * no separate queue or guessed due date. This is not a permission grant.
 */
export function enrichConsumedIncidentPriority(record:AttentionRecord,v:IncidentRecoveryTriageView,
  p:PriorityPolicy,asOf:number):AttentionRecord{
  if(!validPriority(p)||v.status!=='current'||record.id!==v.correlationId||record.state!=='open'||
    !time(asOf)||!time(record.appearedAt)||!time(record.updatedAt)||!time(v.consumedAtMs)||!time(v.dueAtMs)||
    record.appearedAt>record.updatedAt||record.updatedAt>v.consumedAtMs||v.consumedAtMs>asOf||
    v.dueAtMs<=v.consumedAtMs)return record;
  const level=levelAt(v,p,asOf);
  const priority=record.priority==='critical'||level==='critical'?'critical':
    level==='overdue'||record.priority==='high'?'high':record.priority;
  return {...record,priority,dueAt:record.dueAt===null?v.dueAtMs:Math.min(record.dueAt,v.dueAtMs)};
}

/** One explicitly authorized escalation check. No scheduler, push delivery,
 * retry execution or source-state mutation. The existing incident row
 * serializes every cooperating marker writer; audit and inbox are atomic.
 */
export async function notifyIncidentRecoveryEscalation(db:Db,p:Policy|undefined,
  i:IncidentRecoveryTriageIdentity,r:IncidentRecoveryTriageRef):Promise<Result>{
  if(p?.enabled!==true||!validPriority(p)||typeof p.authorizeNoticeLocked!=='function'||
    !validIncidentRecoveryTriage(db,p.triage,i,r))return {status:'unavailable'};
  const ref={correlationId:r.correlationId,attemptEventId:r.attemptEventId,consumedAtMs:r.consumedAtMs};
  const identity={actorId:i.actorId,sessionHash:i.sessionHash};
  try{return await db.tx<Result>(async q=>{
    const v=await readIncidentRecoveryTriageLocked(q,p.triage,identity,ref,true);
    if(v.status!=='current')return {status:v.status==='stale'?'stale':'unavailable'};
    const clock=await q.one<{at:Date}>('select clock_timestamp() as at');
    const now=clock?.at?.getTime();
    if(!time(now)||now<ref.consumedAtMs)return {status:'unavailable'};
    const level=levelAt(v,p,now);
    if(!level)return {status:'not_due'};
    // First overdue goes to the currently effective assignee, otherwise
    // owner. Critical goes to the protected owner, never to an arbitrary ID.
    const recipient=level==='critical'?p.triage.permanentOwnerId:
      v.effectiveAssigneeId??p.triage.permanentOwnerId;
    if(await p.authorizeNoticeLocked(q,{...identity},{...ref},level,recipient)!==true)return {status:'unavailable'};
    if(p.protectedBatchNotices===true){
      if(!p.persistNoticeLocked)return {status:'unavailable'};
      const status=await p.persistNoticeLocked(q,identity,ref,level,recipient,v.dueAtMs);
      return status==='notified'?{status,level}:{status};
    }
    const marker=await q.one<{id:string}>(`select id::text from audit_log
      where action=$1 and target=$2 and data->>'attemptEventId'=$3
        and data->>'level'=$4 and data->>'recipientId'=$5 limit 1`,
      [ACTION,ref.correlationId,ref.attemptEventId,level,recipient]);
    if(marker)return {status:'already_notified'};
    // Use existing notification channel. No incident ID, staff ID, source
    // payload or diagnostic contents in the notification body or data.
    const notice=await q.one<{id:string}>(`insert into notifications(user_id,kind,title,body,data)
      values($1,'incident_admin',$2,$3,$4::jsonb) returning id::text`,
      [recipient,level==='critical'?'Требуется срочная сверка':'Просрочена проверка операции',
        'Откройте очередь «Требуется вмешательство». Повторный запуск запрещён.',
        JSON.stringify({kind:'incident_admin',level})]);
    if(!notice?.id)throw Error('incident_escalation_notification_missing');
    const saved=await q.one<{id:string}>(`insert into audit_log(actor_id,action,target,data)
      values($1,$2,$3,$4) returning id::text`,[identity.actorId,ACTION,ref.correlationId,{
        attemptEventId:ref.attemptEventId,consumedAtMs:ref.consumedAtMs,level,recipientId:recipient,
        dueAtMs:v.dueAtMs,notificationId:notice.id}]);
    if(!saved?.id)throw Error('incident_escalation_marker_missing');
    return {status:'notified',level};
  });}catch{return {status:'uncertain'};}
}
