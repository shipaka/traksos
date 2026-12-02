import type {Queryable} from '../db/index.ts';
import {bad,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';

type CostAttentionRecord={
  id:string;state:'open';priority:'normal';appearedAt:number;updatedAt:number;dueAt:null;
};
export type CostAttentionSnapshot={
  source:'external_cost';
  coverage:'complete'|'partial'|'unavailable';
  records:CostAttentionRecord[];
  asOf:number;
};
type SnapshotRow={asOf:string|Date;hasScopes:boolean;items:unknown};

const validId=/^external_cost_[0-9a-f]{64}$/;
function time(v:unknown):number{
  return v instanceof Date?v.getTime():typeof v==='string'?Date.parse(v):NaN;
}
const validTime=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;

/**
 * One statement snapshot of canonical expense alert cases across all scopes
 * the permanent administrator can currently read. No global organization
 * count, money, scope identifiers, assignees or audit text is returned.
 * Coverage describes stored review cases, NOT completeness of cost evidence,
 * scheduled scans or all platform finance. No grants means unavailable.
 * The owner queue may use normal as neutral presentation priority; it is
 * not an approved escalation severity. No deadline is inferred.
 */
export async function readOwnerAttentionExternalCosts(
  q:Queryable,actor:AuthUser,limit=200,sharedAsOf?:number,
):Promise<CostAttentionSnapshot>{
  if(config.sandboxInstance||!actor||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(!Number.isSafeInteger(limit)||limit<1||limit>200)throw bad('invalid_attention_limit','Допустимый лимит от 1 до 200.');
  if(sharedAsOf!==undefined&&!validTime(sharedAsOf))throw bad('invalid_attention_clock');
  const row=await q.one<SnapshotRow>(`with live_actor as (
    select id from users where id=$1 and status='active' and deleted_at is null
      and 'admin'=any(roles) and admin_preview_until is null
  ), allowed_scopes as (
    select s.id from external_expense_scopes s join external_expense_read_grants g
      on g.scope_id=s.id and g.revoked_at is null
    join live_actor u on u.id=g.user_id where s.enabled
  ), bounded_cases as (
    select c.id,c.state,c.appeared_at as "appearedAt",c.updated_at as "updatedAt"
      from external_expense_alert_cases c join allowed_scopes s on s.id=c.scope_id
      where c.state in ('open','acknowledged')
      order by c.appeared_at,c.id limit $2
  )
  select statement_timestamp() as "asOf",
    exists(select 1 from allowed_scopes) as "hasScopes",
    coalesce((select jsonb_agg(to_jsonb(c) order by c."appearedAt",c.id) from bounded_cases c),'[]'::jsonb) as items
  from live_actor`,[actor.id,limit+1]);
  if(!row)throw forbidden();
  const observedAt=time(row.asOf);
  if(!validTime(observedAt)|| (sharedAsOf!==undefined&&sharedAsOf>observedAt))throw Error('Invalid external expense attention snapshot clock');
  const asOf=sharedAsOf??observedAt;
  const snapshot=(coverage:CostAttentionSnapshot['coverage'],records:CostAttentionRecord[]=[]):CostAttentionSnapshot=>
    ({source:'external_cost',coverage,records,asOf});
  if(row.hasScopes!==true)return snapshot('unavailable');
  if(!Array.isArray(row.items))return snapshot('unavailable');
  let coverage:CostAttentionSnapshot['coverage']=row.items.length>limit?'partial':'complete';
  const records:CostAttentionRecord[]=[];
  const seen=new Set<string>();
  for(const item of row.items.slice(0,limit)){
    if(!item||typeof item!=='object'||typeof item.id!=='string'||!validId.test(item.id)||
      !['open','acknowledged'].includes(item.state)||seen.has(item.id)){
      coverage='partial';continue;
    }
    const appearedAt=time(item.appearedAt),updatedAt=time(item.updatedAt);
    if(!validTime(appearedAt)||!validTime(updatedAt)||appearedAt>updatedAt||updatedAt>asOf){
      coverage='partial';continue;
    }
    seen.add(item.id);
    records.push({id:item.id,state:'open',priority:'normal',appearedAt,updatedAt,dueAt:null});
  }
  return snapshot(coverage,records);
}

/** Resolve only the minimal financial navigation context for an opaque queue ID.
 * No existence oracle for foreign/disabled scopes or revoked grants.
 * The destination must independently authorize its own detail/read/action.
 * Resolved cases remain navigable for stale queue entries, not active tasks.
 */
export async function locateOwnerAttentionExternalCost(q:Queryable,actor:AuthUser,alertId:string){
  if(config.sandboxInstance||!actor||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(typeof alertId!=='string'||!validId.test(alertId))throw bad('invalid_expense_alert_id');
  const row=await q.one<{authorized:boolean;id:string|null;accountingKey:string|null;serviceKey:string|null;currency:string|null;state:string|null}>(`
    with live_actor as (
      select id from users where id=$1 and status='active' and deleted_at is null
        and 'admin'=any(roles) and admin_preview_until is null
    ), matching as (
      select c.id,s.accounting_key as "accountingKey",s.service_key as "serviceKey",s.currency,c.state
      from external_expense_alert_cases c join external_expense_scopes s on s.id=c.scope_id and s.enabled
      join external_expense_read_grants g on g.scope_id=s.id and g.revoked_at is null
      join live_actor u on u.id=g.user_id where c.id=$2
    )
    select exists(select 1 from live_actor) as authorized,m.id,m."accountingKey",m."serviceKey",m.currency,m.state
      from (select 1) anchor left join matching m on true`,[actor.id,alertId]);
  if(!row?.authorized)throw forbidden();
  if(row.id!==alertId||row.accountingKey===null||row.serviceKey===null||row.currency===null||
    !['open','acknowledged','resolved'].includes(row.state??''))throw notFound();
  return {id:row.id,scope:{accountingKey:row.accountingKey,serviceKey:row.serviceKey,currency:row.currency},
    state:row.state};
}
