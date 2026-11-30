import {config} from '../config.ts';
import type {Db} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {rollupExternalExpenses,type ExpenseRollupPeriod,type ExpenseServiceEvidence} from '../domain/externalExpenseRollup.ts';
import type {ExpenseFact,ExpenseCoverage} from '../domain/externalCostEvidence.ts';

type Snapshot = {scopeCount:number;facts:ExpenseFact[];coverage:ExpenseCoverage[]};
const key=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(s);
function civilDay(s:string):number{
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;
  const n=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n:NaN;
}
const sql=`with scopes as (
    select s.id,s.accounting_key,s.service_key,s.currency
    from external_expense_scopes s join external_expense_read_grants g
      on g.scope_id=s.id and g.user_id=$1 and g.revoked_at is null
    join users u on u.id=g.user_id and u.status='active' and u.deleted_at is null
      and u.admin_preview_until is null and 'admin'=any(u.roles)
    where s.enabled and s.accounting_key=$2 and s.currency=$3 and s.service_key=any($4::text[])
  ), authorized as (
    select count(*)::int as n from scopes
  ), facts as (
    select s.accounting_key as "accountingKey",s.service_key as "serviceKey",s.currency,
      x.operation_key as "operationKey",x.source_ref as "sourceRef",
      to_char(x.accounting_day,'YYYY-MM-DD') as day,x.state,x.category,x.kind,x.amount_minor as "amountMinor"
    from scopes s join external_expense_facts x on x.scope_id=s.id
    where (select n from authorized)=cardinality($4::text[])
      and x.accounting_day >= $5::date and x.accounting_day < $6::date
    limit 100001
  ), coverage as (
    select s.accounting_key as "accountingKey",s.service_key as "serviceKey",s.currency,
      to_char(x.accounting_day,'YYYY-MM-DD') as day,x.complete,
      case when x.usage_unit is null then null else jsonb_build_object('unit',x.usage_unit,'count',x.usage_count) end as usage
    from scopes s join external_expense_day_coverage x on x.scope_id=s.id
    where (select n from authorized)=cardinality($4::text[])
      and x.accounting_day >= $5::date and x.accounting_day < $6::date
    limit 36601
  )
  select (select n from authorized) as "scopeCount",
    (select coalesce(jsonb_agg(to_jsonb(f)),'[]'::jsonb) from facts f) as facts,
    (select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) from coverage c) as coverage`;

/** Internal read-only bridge. The caller must obtain the expected inventory
 * from trusted accounting configuration; this is not an HTTP endpoint.
 * Only explicitly authorized selected services are aggregated, never a claim
 * of complete enterprise costs. Both postings and coverage share a snapshot.
 */
export async function readExternalExpenseRollup(db:Db,actor:AuthUser,
  period:ExpenseRollupPeriod,now:()=>Date=()=>new Date()){
  if(config.sandboxInstance||!actor.roles.includes('admin')||actor.status!=='active')throw forbidden();
  const expected=period.expectedServiceKeys;
  const asOf=now().toISOString().slice(0,10);
  const from=civilDay(period.startDay),to=civilDay(period.endDay);
  if(!key(period.accountingKey)||!Array.isArray(expected)||!expected.length||expected.length>100||
    !expected.every(key)||new Set(expected).size!==expected.length||! /^[A-Z]{3}$/.test(period.currency)||
    !Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>366*86400000||period.endDay>asOf)
    throw bad('invalid_expense_scope','Недопустимый период или состав сервисов.');
  const result=await db.tx(async q=>{
    const active=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and deleted_at is null and admin_preview_until is null and 'admin'=any(roles) for share`,[actor.id]);
    if(!active)throw forbidden();
    return q.one<Snapshot>(sql,[actor.id,period.accountingKey,period.currency,[...expected],period.startDay,period.endDay]);
  });
  // Missing or revoked scopes are deliberately indistinguishable from absent
  // scopes; do not reveal which service the actor cannot read.
  if(!result||result.scopeCount!==expected.length)throw forbidden();
  if(!Array.isArray(result.facts)||!Array.isArray(result.coverage)||result.facts.length>100000||
    result.coverage.length>36600)return {status:'unknown' as const,reason:'source_limit' as const,totals:null};
  const rows=new Map<string,{serviceKey:string;facts:ExpenseFact[];coverage:ExpenseCoverage[]}>();
  for(const serviceKey of expected)rows.set(serviceKey,{serviceKey,facts:[],coverage:[]});
  for(const fact of result.facts){
    const row=fact&&rows.get(fact.serviceKey);
    if(!row)return {status:'unknown' as const,reason:'unexpected_scope' as const,totals:null};
    row.facts.push(fact);
  }
  for(const item of result.coverage){
    const row=item&&rows.get(item.serviceKey);
    if(!row)return {status:'unknown' as const,reason:'unexpected_scope' as const,totals:null};
    row.coverage.push(item);
  }
  const evidence:ExpenseServiceEvidence[]=[...rows.values()];
  return rollupExternalExpenses(period,evidence,asOf);
}
