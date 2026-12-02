import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {projectExternalCost,type ExpenseScope} from '../domain/externalCostEvidence.ts';
import {observeExternalCostAlert,type ExternalCostAlertObservation} from '../domain/externalCostAlert.ts';
import {validateExternalCostQuery,externalCostPeriod,type ExternalCostQuery} from './externalCostAdminRead.ts';
import {ExternalCostPgSource} from './externalCostPgSource.ts';

type Candidate=Extract<ExternalCostAlertObservation,{status:'candidate'}>;
type State='open'|'acknowledged'|'resolved';
type AlertCase={id:string;state:State;responsibleId:string|null;revision:number;observation:Candidate};
type Action='assign'|'acknowledge'|'resolve'|'reopen';
export type AlertCommand={id:string;expectedRevision:number;action:Action;reason:string;responsibleId?:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const alertId=/^external_cost_[0-9a-f]{64}$/;
const fields='id,state,responsible_id as "responsibleId",revision::float8 as revision,observation';
const source=new ExternalCostPgSource();

function checkActor(actor:AuthUser){
  if(config.sandboxInstance||!actor||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
}
async function live(q:Queryable,userId:string){
  return q.one(`select id from users where id=$1 and status='active' and deleted_at is null
    and 'admin'=any(roles) and admin_preview_until is null for share`,[userId]);
}
async function grant(q:Queryable,scopeId:string,userId:string,manage:boolean){
  if(!await q.one(`select scope_id from external_expense_read_grants
    where scope_id=$1 and user_id=$2 and revoked_at is null for share`,[scopeId,userId]))throw forbidden();
  if(manage&&!await q.one(`select scope_id from external_expense_alert_grants
    where scope_id=$1 and user_id=$2 and revoked_at is null for share`,[scopeId,userId]))throw forbidden();
}
async function lockScope(q:Queryable,actor:AuthUser,scope:ExpenseScope){
  if(!await live(q,actor.id))throw forbidden();
  const row=await q.one<{id:string}>(`select id from external_expense_scopes
    where accounting_key=$1 and service_key=$2 and currency=$3 and enabled for update`,[scope.accountingKey,scope.serviceKey,scope.currency]);
  if(!row)throw forbidden();
  await grant(q,row.id,actor.id,true);
  return row.id;
}
async function history(q:Queryable,actor:AuthUser,action:'observed'|'changed'|Action,reason:string,before:AlertCase|null,after:AlertCase){
  await q.query(`insert into external_expense_alert_history(alert_id,revision,actor_id,action,reason,before_value,after_value)
    values($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)`,
    [after.id,after.revision,actor.id,action,reason,before===null?null:JSON.stringify(before),JSON.stringify(after)]);
}
function same(a:Candidate,b:Candidate){
  return a.id===b.id&&a.kind===b.kind&&a.currency===b.currency&&a.deltaMinor===b.deltaMinor&&
    a.baselineMinor===b.baselineMinor&&a.currentMinor===b.currentMinor&&a.growthBps===b.growthBps;
}
function nextRevision(old:AlertCase){
  if(!Number.isSafeInteger(old.revision)||old.revision>=Number.MAX_SAFE_INTEGER)
    throw conflict('expense_alert_revision_limit','Исчерпан диапазон ревизий.');
}

/** Explicit internal scan. The same scope lock is used by controlled imports.
 * Reads configured policy and financial facts from PostgreSQL, never accepts
 * a candidate supplied by a client. No automatic close or reopen.
 */
export async function scanExternalCostAlert(db:Db,actor:AuthUser,input:ExternalCostQuery,now=()=>new Date()){
  return db.tx(q=>scanExternalCostAlertInTransaction(q,actor,input,now));
}

/** Internal transaction composition for the scheduler; no HTTP entry point. */
export async function scanExternalCostAlertInTransaction(q:Queryable,actor:AuthUser,input:ExternalCostQuery,now=()=>new Date()){
  checkActor(actor);
  const asOf=now().toISOString().slice(0,10);
  validateExternalCostQuery(input,asOf);
    const scopeId=await lockScope(q,actor,input);
    const snapshot=await source.readAuthorizedSnapshot(q,actor.id,input);
    if(snapshot.status==='denied')throw forbidden();
    if(snapshot.status!=='ready'||!snapshot.policy)return {status:'unknown' as const,reason:'source_or_policy_unavailable'};
    if(snapshot.scope.accountingKey!==input.accountingKey||snapshot.scope.serviceKey!==input.serviceKey||snapshot.scope.currency!==input.currency)
      return {status:'unknown' as const,reason:'scope_mismatch'};
    const earlier=new Set(snapshot.baseline.facts.map(f=>f.operationKey));
    if(snapshot.current.facts.some(f=>earlier.has(f.operationKey)))return {status:'unknown' as const,reason:'cross_period_duplicate'};
    const b=projectExternalCost(externalCostPeriod(input,false),snapshot.baseline.facts,snapshot.baseline.coverage,asOf);
    const c=projectExternalCost(externalCostPeriod(input,true),snapshot.current.facts,snapshot.current.coverage,asOf);
    const observation=observeExternalCostAlert(b,c,snapshot.policy,asOf);
    if(observation.status!=='candidate')return observation;
    const old=await q.one<AlertCase>(`select ${fields} from external_expense_alert_cases where id=$1 and scope_id=$2 for update`,[observation.id,scopeId]);
    if(old&&same(old.observation,observation))return {status:'unchanged' as const,alert:old};
    let updated:AlertCase|null;
    if(old){
      nextRevision(old);
      updated=await q.one<AlertCase>(`update external_expense_alert_cases set observation=$3::jsonb,revision=revision+1,updated_at=now()
        where id=$1 and scope_id=$2 returning ${fields}`,[old.id,scopeId,JSON.stringify(observation)]);
    }else{
      updated=await q.one<AlertCase>(`insert into external_expense_alert_cases(id,scope_id,baseline_start,baseline_end,current_start,current_end,policy,observation)
        values($1,$2,$3::date,$4::date,$5::date,$6::date,$7::jsonb,$8::jsonb) returning ${fields}`,
        [observation.id,scopeId,input.baselineStartDay,input.baselineEndDay,input.currentStartDay,input.currentEndDay,JSON.stringify(snapshot.policy),JSON.stringify(observation)]);
    }
    if(!updated)throw conflict('expense_alert_write','Не удалось сохранить наблюдение.');
    await history(q,actor,old?'changed':'observed','Сверенные расходы превысили заданный порог.',old,updated);
    if(old&&updated.state!=='resolved')await notifyResponsible(q,scopeId,updated);
    return {status:old?'updated' as const:'created' as const,alert:updated};
}

/** Existing durable inbox, in the same transaction as the unique case revision.
 * Generic content is safe even if a grant is subsequently revoked.
 * No push attempt or raw financial payload. */
async function notifyResponsible(q:Queryable,scopeId:string,row:AlertCase){
  if(!row.responsibleId||row.state==='resolved')return;
  await q.query(`insert into notifications(user_id,kind,title,body,data)
    select u.id,'external_cost_review','Требуется проверка','Откройте административный раздел для проверки доступных задач.','{}'::jsonb
    from users u join external_expense_read_grants g on g.user_id=u.id and g.scope_id=$1 and g.revoked_at is null
    where u.id=$2 and u.status='active' and u.deleted_at is null and 'admin'=any(u.roles) and u.admin_preview_until is null`,[scopeId,row.responsibleId]);
}

/** Explicit human decisions, optimistic revision, no financial side effects.
 * An assignee must have current live admin access and an active scope read grant.
 */
export async function updateExternalCostAlert(db:Db,actor:AuthUser,scope:ExpenseScope,cmd:AlertCommand){
  checkActor(actor);
  if(!cmd||!alertId.test(cmd.id)||!Number.isSafeInteger(cmd.expectedRevision)||cmd.expectedRevision<1||
    !['assign','acknowledge','resolve','reopen'].includes(cmd.action)||typeof cmd.reason!=='string'||
    cmd.reason.trim().length<10||cmd.reason.trim().length>500||
    (cmd.action==='assign'?(typeof cmd.responsibleId!=='string'||!uuid.test(cmd.responsibleId)):cmd.responsibleId!==undefined))
    throw bad('invalid_expense_alert_action','Некорректное действие или причина.');
  return db.tx(async q=>{
    const scopeId=await lockScope(q,actor,scope);
    const old=await q.one<AlertCase>(`select ${fields} from external_expense_alert_cases where id=$1 and scope_id=$2 for update`,[cmd.id,scopeId]);
    if(!old)throw notFound();
    if(old.revision!==cmd.expectedRevision)throw conflict('expense_alert_revision_changed','Предупреждение изменилось.');
    nextRevision(old);
    let state=old.state,responsibleId=old.responsibleId;
    switch(cmd.action){
      case 'assign':
        if(state==='resolved'||!await live(q,cmd.responsibleId!))throw forbidden();
        await grant(q,scopeId,cmd.responsibleId!,false);
        if(responsibleId===cmd.responsibleId)return old;
        responsibleId=cmd.responsibleId!;
        break;
      case 'acknowledge':
        if(state!=='open')throw conflict('expense_alert_state','Недопустимый статус.');
        state='acknowledged';break;
      case 'resolve':
        if(state==='resolved')throw conflict('expense_alert_state','Предупреждение уже закрыто.');
        state='resolved';break;
      case 'reopen':
        if(state!=='resolved')throw conflict('expense_alert_state','Предупреждение не закрыто.');
        state='open';break;
    }
    const updated=await q.one<AlertCase>(`update external_expense_alert_cases set state=$3,responsible_id=$4,
      revision=revision+1,updated_at=now() where id=$1 and scope_id=$2 returning ${fields}`,
      [old.id,scopeId,state,responsibleId]);
    if(!updated)throw conflict('expense_alert_write','Не удалось сохранить действие.');
    await history(q,actor,cmd.action,cmd.reason.trim(),old,updated);
    if(cmd.action==='assign'||cmd.action==='reopen')await notifyResponsible(q,scopeId,updated);
    return updated;
  });
}
