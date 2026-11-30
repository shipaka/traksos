import {projectDebtCalendar} from '../domain/debtCalendar.ts';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import type {DebtScope,DebtSnapshot} from '../domain/debtObligations.ts';
import type {BankDebtSnapshot} from '../domain/debtBankReconciliation.ts';
import {summarizeDebtCounterparties,projectOwnLiquidity,type OwnLiquidityEvidence,type LiquidityAssumption} from '../domain/debtLiquidity.ts';

export interface DebtReportRequest extends DebtScope {liquidity?:LiquidityAssumption}
export type DebtSourceResult =
  | {status:'denied'|'unavailable'}
  | {status:'ready';debt:DebtSnapshot;bank:BankDebtSnapshot;opening:OwnLiquidityEvidence|null};
/** The canonical adapter must check the actor's explicit financial read grant
 * for the legal entity AND currency. It must fetch all relevant evidence in a
 * single consistent snapshot, including historical status/due dates, cutoff,
 * canonical allocations and independently reconciled bank coverage.
 * No inferred grants from admin role, client-provided source, provider calls,
 * writes, or truncated inventories. The opening balance is optional, separate
 * proof of unrestricted own funds. A partial source must not certify coverage.
 */
export interface CanonicalDebtReportSource {
  readAuthorizedSnapshot(q:Queryable,actorId:string,scope:DebtScope):Promise<DebtSourceResult>;
}
const scopeKey=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
function validDay(s:unknown):s is string{
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const ms=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===s;
}
function moscowDay(now:Date){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const part=(type:string)=>parts.find(p=>p.type===type)?.value;
  return part('year')+'-'+part('month')+'-'+part('day');
}
const unknown=(reason:string)=>({status:'unknown' as const,reason,summary:null,liquidity:null,calendar:null});
/** Internal read-only API contract, gated by explicit source injection.
 * Until a canonical adapter with real scoped grants exists, do not instantiate
 * from existing internal payment status or manual accounting attestations.
 */
export async function readDebtReport(db:Db,source:CanonicalDebtReportSource,actor:AuthUser,
  request:DebtReportRequest,now:()=>Date=()=>new Date()){
  if(config.sandboxInstance||!actor||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(!request||typeof request.accountingKey!=='string'||!scopeKey.test(request.accountingKey)||
    typeof request.currency!=='string'||! /^[A-Z]{3}$/.test(request.currency)||
    !validDay(request.asOfDay)||request.asOfDay>=moscowDay(now()))
    throw bad('invalid_debt_scope','Укажите завершённый учётный день (МСК), юрлицо и валюту.');
  const a=request.liquidity;
  if(a!==undefined&&(!a||!Number.isSafeInteger(a.horizonDays)||a.horizonDays<1||a.horizonDays>366||
    typeof a.reserveMinor!=='string'||! /^(0|[1-9][0-9]{0,29})$/.test(a.reserveMinor)))
    throw bad('invalid_liquidity_input');
  const scope={accountingKey:request.accountingKey,currency:request.currency,asOfDay:request.asOfDay};
  return db.tx(async q=>{
    const live=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
      and deleted_at is null and admin_preview_until is null and 'admin'=any(roles) for share`,[actor.id]);
    if(!live)throw forbidden();
    const snapshot=await source.readAuthorizedSnapshot(q,actor.id,scope);
    if(snapshot.status==='denied')throw forbidden();
    if(snapshot.status!=='ready')return unknown('source_unavailable');
    const actual=snapshot.debt?.scope;
    if(!actual||actual.accountingKey!==scope.accountingKey||actual.currency!==scope.currency||actual.asOfDay!==scope.asOfDay)
      return unknown('scope_mismatch');
    const summary=summarizeDebtCounterparties(snapshot.debt,snapshot.bank);
    if(summary.status!=='complete')return unknown(summary.reason);
    const calendar=projectDebtCalendar(snapshot.debt,snapshot.bank);
    if(calendar.status!=='complete')return unknown(calendar.reason);
    const liquidity=a===undefined?null:snapshot.opening===null?
      {status:'unknown' as const,reason:'balance_coverage_gap',scenarios:null}:
      projectOwnLiquidity(snapshot.debt,snapshot.bank,snapshot.opening,a);
    // DTO includes authorized counterparty keys, not bank transfer keys,
    // contracts, raw evidence, source refs, or arbitrary source fields.
    return {status:'report' as const,scope,cutoffTimezone:'Europe/Moscow' as const,summary:{...summary,scope},calendar,
      liquidity:liquidity?.status==='scenario'?{...liquidity,scope}:liquidity};
  });
}
