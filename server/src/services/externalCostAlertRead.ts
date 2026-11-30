import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import type {ExpenseScope} from '../domain/externalCostEvidence.ts';

type AlertState='open'|'acknowledged'|'resolved';
type Filter='active'|'resolved'|'all';
type Summary={id:string;state:AlertState;responsibleId:string|null;revision:number;appearedAt:string;updatedAt:string};
type Detail=Summary&{baselineStartDay:string;baselineEndDay:string;currentStartDay:string;currentEndDay:string;policy:unknown;observation:unknown};
const key=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const id=/^external_cost_[0-9a-f]{64}$/;
function validate(actor:AuthUser,scope:ExpenseScope,limit:number){
  if(config.sandboxInstance||!actor||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(!scope||!key.test(scope.accountingKey)||!key.test(scope.serviceKey)||!/^[A-Z]{3}$/.test(scope.currency)||
    !Number.isSafeInteger(limit)||limit<1||limit>100)throw bad('invalid_expense_alert_query','Некорректная область или лимит.');
}
async function authorize(q:Queryable,actor:AuthUser,scope:ExpenseScope,manage=false){
  const u=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
    and 'admin'=any(roles) and admin_preview_until is null for share`,[actor.id]);
  if(!u)throw forbidden();
  const s=await q.one<{id:string}>(`select id from external_expense_scopes where accounting_key=$1
    and service_key=$2 and currency=$3 and enabled for share`,[scope.accountingKey,scope.serviceKey,scope.currency]);
  if(!s)throw forbidden();
  if(!await q.one(`select scope_id from external_expense_read_grants where scope_id=$1
    and user_id=$2 and revoked_at is null for share`,[s.id,actor.id]))throw forbidden();
  if(manage&&!await q.one(`select scope_id from external_expense_alert_grants where scope_id=$1
    and user_id=$2 and revoked_at is null for share`,[s.id,actor.id]))throw forbidden();
  return s.id;
}
const summary=`id,state,responsible_id as "responsibleId",revision::float8 as revision,
  appeared_at as "appearedAt",updated_at as "updatedAt"`;
const detail=`${summary},to_char(baseline_start,'YYYY-MM-DD') as "baselineStartDay",
  to_char(baseline_end,'YYYY-MM-DD') as "baselineEndDay",to_char(current_start,'YYYY-MM-DD') as "currentStartDay",
  to_char(current_end,'YYYY-MM-DD') as "currentEndDay",policy,observation`;

/** Scope-specific list. No raw invoices, audit reasons or financial amounts. */
export async function listExternalCostAlerts(db:Db,actor:AuthUser,scope:ExpenseScope,filter:Filter='active',limit=50){
  validate(actor,scope,limit);
  if(!['active','resolved','all'].includes(filter))throw bad('invalid_expense_alert_filter');
  return db.tx(async q=>{
    const scopeId=await authorize(q,actor,scope);
    const rows=await q.query<Summary>(`select ${summary} from external_expense_alert_cases where scope_id=$1
      and ($2='all' or ($2='active' and state<>'resolved') or ($2='resolved' and state='resolved'))
      order by updated_at desc,id limit $3`,[scopeId,filter,limit+1]);
    return {items:rows.slice(0,limit),truncated:rows.length>limit};
  });
}
export async function readExternalCostAlert(db:Db,actor:AuthUser,scope:ExpenseScope,alertId:string){
  validate(actor,scope,1);
  if(!id.test(alertId))throw bad('invalid_expense_alert_id');
  return db.tx(async q=>{
    const scopeId=await authorize(q,actor,scope);
    const row=await q.one<Detail>(`select ${detail} from external_expense_alert_cases where scope_id=$1 and id=$2`,[scopeId,alertId]);
    if(!row)throw notFound();
    return row;
  });
}
/** Review history contains explicit human reasons; manage access required.
 * No raw before/after JSON or primary documents in the API.
 */
export async function readExternalCostAlertHistory(db:Db,actor:AuthUser,scope:ExpenseScope,alertId:string,limit=50){
  validate(actor,scope,limit);
  if(!id.test(alertId))throw bad('invalid_expense_alert_id');
  return db.tx(async q=>{
    const scopeId=await authorize(q,actor,scope,true);
    if(!await q.one('select id from external_expense_alert_cases where scope_id=$1 and id=$2',[scopeId,alertId]))throw notFound();
    const rows=await q.query(`select revision::float8 as revision,actor_id as "actorId",action,reason,created_at as "createdAt"
      from external_expense_alert_history where alert_id=$1 order by revision desc limit $2`,[alertId,limit+1]);
    return {items:rows.slice(0,limit),truncated:rows.length>limit};
  });
}

/** Handoff for #338: only authorized active cases, no money or private metadata.
 * Coverage is partial if bounded; no invented priority, deadline or global completeness.
 * Acknowledged is still open, not deferred.
 */
export async function readExternalCostAttention(db:Db,actor:AuthUser,scope:ExpenseScope,limit=50){
  const result=await listExternalCostAlerts(db,actor,scope,'active',limit);
  return {source:'external_cost' as const,coverage:result.truncated?'partial' as const:'complete' as const,
    scopeOnly:true,records:result.items.map(x=>({id:x.id,state:'open' as const,appearedAt:new Date(x.appearedAt).getTime(),
      updatedAt:new Date(x.updatedAt).getTime(),dueAt:null}))};
}
