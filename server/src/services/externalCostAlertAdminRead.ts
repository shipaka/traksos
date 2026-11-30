import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import type {ExpenseScope} from '../domain/externalCostEvidence.ts';
import type {ExternalCostAlertObservation} from '../domain/externalCostAlert.ts';
type State='open'|'acknowledged'|'resolved'|'all';
type CaseRow={id:string;state:Exclude<State,'all'>;revision:number;responsibleId:string|null;
  responsibleActive:boolean;baselineStart:string;baselineEnd:string;currentStart:string;currentEnd:string;
  observation:Extract<ExternalCostAlertObservation,{status:'candidate'}>;updatedAt:Date};
const key=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const alertId=/^external_cost_[0-9a-f]{64}$/;
export function validateAlertScope(scope:ExpenseScope){
  if(!scope||!key.test(scope.accountingKey)||!key.test(scope.serviceKey)||! /^[A-Z]{3}$/.test(scope.currency))
    throw bad('invalid_expense_scope');
}
async function authorize(q:Queryable,actor:AuthUser,scope:ExpenseScope,manage=false){
  if(config.sandboxInstance||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  const live=await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
    and admin_preview_until is null and 'admin'=any(roles) for share`,[actor.id]);
  if(!live)throw forbidden();
  const s=await q.one<{id:string}>(`select id from external_expense_scopes where enabled
    and accounting_key=$1 and service_key=$2 and currency=$3 for share`,
    [scope.accountingKey,scope.serviceKey,scope.currency]);
  if(!s)throw forbidden();
  if(!await q.one(`select scope_id from external_expense_read_grants where scope_id=$1
    and user_id=$2 and revoked_at is null for share`,[s.id,actor.id]))throw forbidden();
  const management=!!await q.one(`select scope_id from external_expense_alert_grants where scope_id=$1
    and user_id=$2 and revoked_at is null for share`,[s.id,actor.id]);
  if(manage&&!management)throw forbidden();
  return {scopeId:s.id,management};
}
export async function listExternalCostAlerts(db:Db,actor:AuthUser,scope:ExpenseScope,
  state:State='all',limit=30,after?:string){
  validateAlertScope(scope);
  if(!['all','open','acknowledged','resolved'].includes(state)||!Number.isSafeInteger(limit)||limit<1||limit>100||
    (after!==undefined&&!alertId.test(after)))throw bad('invalid_alert_filter');
  return db.tx(async q=>{
    const a=await authorize(q,actor,scope);
    // Stable ID ordering avoids duplicates from updated timestamps. This is
    // a live page, not a frozen export; new lower IDs require first-page reload.
    const rows=await q.query<CaseRow>(`select c.id,c.state,c.revision::float8 as revision,
      c.responsible_id as "responsibleId",
      exists(select 1 from users u join external_expense_read_grants g on g.user_id=u.id
        and g.scope_id=c.scope_id and g.revoked_at is null where u.id=c.responsible_id
        and u.status='active' and u.deleted_at is null and u.admin_preview_until is null
        and 'admin'=any(u.roles)) as "responsibleActive",
      to_char(c.baseline_start,'YYYY-MM-DD') as "baselineStart",
      to_char(c.baseline_end,'YYYY-MM-DD') as "baselineEnd",
      to_char(c.current_start,'YYYY-MM-DD') as "currentStart",
      to_char(c.current_end,'YYYY-MM-DD') as "currentEnd",c.observation,c.updated_at as "updatedAt"
      from external_expense_alert_cases c where c.scope_id=$1 and ($2='all' or c.state=$2)
      and ($3::text is null or c.id>$3) order by c.id limit $4`,[a.scopeId,state,after??null,limit+1]);
    const items=rows.slice(0,limit).map(r=>({
      id:r.id,state:r.state,revision:r.revision,responsibleId:r.responsibleActive?r.responsibleId:null,
      assignment:r.responsibleId===null?'unassigned':r.responsibleActive?'active':'access_revoked',
      baselineStart:r.baselineStart,baselineEnd:r.baselineEnd,currentStart:r.currentStart,currentEnd:r.currentEnd,
      updatedAt:r.updatedAt,
      observation:{kind:r.observation.kind,currency:r.observation.currency,
        baselineMinor:String(r.observation.baselineMinor),currentMinor:String(r.observation.currentMinor),
        deltaMinor:String(r.observation.deltaMinor),growthBps:r.observation.growthBps}
    }));
    return {items,nextCursor:rows.length>limit?items[items.length-1].id:null,canManage:a.management};
  });
}
export async function listExternalCostAssignees(db:Db,actor:AuthUser,scope:ExpenseScope){
  validateAlertScope(scope);
  return db.tx(async q=>{
    const a=await authorize(q,actor,scope,true);
    const rows=await q.query<{id:string;name:string|null}>(`select u.id,u.name from users u
      join external_expense_read_grants g on g.user_id=u.id and g.scope_id=$1 and g.revoked_at is null
      where u.status='active' and u.deleted_at is null and u.admin_preview_until is null
        and 'admin'=any(u.roles) order by u.id limit 101`,[a.scopeId]);
    return rows.length>100?{status:'unknown' as const,items:[]}:{status:'available' as const,items:rows};
  });
}
