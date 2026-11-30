import type {DebtSnapshot,DebtClass,DebtDirection} from './debtObligations.ts';
import {projectBankReconciledObligations,type BankDebtSnapshot} from './debtBankReconciliation.ts';

type Aggregate={outstanding:bigint;overdue:bigint;unknownDue:bigint;overpayment:bigint;settled:bigint;count:number;pendingEvents:number};
const empty=():Aggregate=>({outstanding:0n,overdue:0n,unknownDue:0n,overpayment:0n,settled:0n,count:0,pendingEvents:0});
function serialize(b:Aggregate){return {outstandingMinor:b.outstanding.toString(),overdueMinor:b.overdue.toString(),
  unknownDueMinor:b.unknownDue.toString(),overpaymentMinor:b.overpayment.toString(),settledMinor:b.settled.toString(),
  obligationCount:b.count,pendingEventCount:b.pendingEvents};}
export function summarizeDebtCounterparties(debt:DebtSnapshot,bank:BankDebtSnapshot){
  const r=projectBankReconciledObligations(debt,bank);
  if(r.status!=='complete')return {status:'unknown' as const,reason:r.reason,groups:[],totals:null};
  const groups=new Map<string,{counterpartyKey:string;funds:DebtClass;direction:DebtDirection;balance:Aggregate;uncertainCount:number}>();
  for(const item of r.items){
    const id=JSON.stringify([item.counterpartyKey,item.funds,item.direction]);
    let g=groups.get(id);
    if(!g){g={counterpartyKey:item.counterpartyKey,funds:item.funds,direction:item.direction,balance:empty(),uncertainCount:0};groups.set(id,g);}
    if(!item.includedInConfirmedTotals){g.uncertainCount++;continue;}
    const b=g.balance;b.count++;b.outstanding+=BigInt(item.outstandingMinor);b.overpayment+=BigInt(item.overpaymentMinor);
    b.settled+=BigInt(item.settledMinor);b.pendingEvents+=item.pendingEventCount;
    if(item.maturity==='overdue')b.overdue+=BigInt(item.outstandingMinor);
    if(item.maturity==='unknown_due')b.unknownDue+=BigInt(item.outstandingMinor);
  }
  return {status:'complete' as const,scope:r.scope,totals:r.totals,
    groups:[...groups.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,g])=>({
      counterpartyKey:g.counterpartyKey,funds:g.funds,direction:g.direction,
      ...serialize(g.balance),uncertainCount:g.uncertainCount})),
    uncertainCount:r.uncertainCount,nettingApplied:false as const,revenueRecognized:false as const};
}

/** Independently certified unrestricted OWN funds at the same civil cutoff.
 * The upstream source must exclude transit, holds and restricted money,
 * reconcile all relevant accounts and avoid counting credit limits as funds.
 */
export interface OwnLiquidityEvidence {
  accountingKey:string;currency:string;asOfDay:string;
  coverage:'complete'|'partial';availableOwnMinor:string;sourceRef:string;
}
export interface LiquidityAssumption {horizonDays:number;reserveMinor:string}
const amount=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(v);
function unknown(reason:string){return {status:'unknown' as const,reason,scenarios:null};}
function dateNumber(s:string){return Date.parse(s+'T00:00:00Z')/86400000;}
/** Selected-obligation stress model, NOT total cash forecast. No hypothetical
 * borrowing, new sales or arbitrary offset of transit money. Overdue and
 * undated payables are assumed due on day 0 in both scenarios; overdue and
 * undated receivables are excluded from both as timing is unknown.
 */
export function projectOwnLiquidity(debt:DebtSnapshot,bank:BankDebtSnapshot,
  opening:OwnLiquidityEvidence,assumption:LiquidityAssumption){
  const r=projectBankReconciledObligations(debt,bank);
  if(r.status!=='complete')return unknown(r.reason);
  const scope=r.scope;
  if(!opening||opening.coverage!=='complete')return unknown('balance_coverage_gap');
  if(opening.accountingKey!==scope.accountingKey||opening.currency!==scope.currency||opening.asOfDay!==scope.asOfDay)
    return unknown('balance_scope_mismatch');
  if(!amount(opening.availableOwnMinor)||typeof opening.sourceRef!=='string'||!opening.sourceRef.trim()||
    opening.sourceRef.length>200||!assumption||!amount(assumption.reserveMinor)||
    !Number.isSafeInteger(assumption.horizonDays)||assumption.horizonDays<1||assumption.horizonDays>366)
    return unknown('invalid_liquidity_input');
  const reserve=BigInt(assumption.reserveMinor),initial=BigInt(opening.availableOwnMinor);
  const horizon=assumption.horizonDays,cutoff=dateNumber(scope.asOfDay);
  const days=Array.from({length:horizon+1},()=>({incoming:0n,outgoing:0n}));
  let overdueReceivables=0n,undatedReceivables=0n,undatedPayables=0n,overduePayables=0n,
    laterReceivables=0n,laterPayables=0n,transitReceivables=0n,transitPayables=0n,
    excludedOverpayments=0n,pendingOwnEvents=0,uncertainOwnObligations=0;
  for(const item of r.items){
    if(item.funds==='own')pendingOwnEvents+=item.pendingEventCount;
    if(!item.includedInConfirmedTotals){if(item.funds==='own')uncertainOwnObligations++;continue;}
    const n=BigInt(item.outstandingMinor);
    if(item.funds==='transit'){
      if(item.direction==='receivable')transitReceivables+=n;else transitPayables+=n;
      continue;
    }
    excludedOverpayments+=BigInt(item.overpaymentMinor);
    if(n===0n)continue;
    const distance=item.dueDay===null?null:dateNumber(item.dueDay)-cutoff;
    if(item.direction==='receivable'){
      if(distance===null)undatedReceivables+=n;
      else if(distance<0)overdueReceivables+=n;
      else if(distance>horizon)laterReceivables+=n;
      else days[distance].incoming+=n;
    }else{
      if(distance===null){undatedPayables+=n;days[0].outgoing+=n;}
      else if(distance<0){overduePayables+=n;days[0].outgoing+=n;}
      else if(distance>horizon)laterPayables+=n;
      else days[distance].outgoing+=n;
    }
  }
  let scheduled=initial,stress=initial,scheduledMin=initial,stressMin=initial;
  let firstScheduledBelowReserve:number|null=initial<reserve?0:null;
  let firstStressBelowReserve:number|null=initial<reserve?0:null;
  let firstScheduledNegative:number|null=null,firstStressNegative:number|null=null;
  const timeline=days.map((d,i)=>{
    // Payables are considered before assumed receipts on the same day. This
    // conservative intraday convention prevents concealing a funding gap.
    scheduled-=d.outgoing;stress-=d.outgoing;
    if(scheduled<scheduledMin)scheduledMin=scheduled;
    if(stress<stressMin)stressMin=stress;
    if(scheduled<reserve&&firstScheduledBelowReserve===null)firstScheduledBelowReserve=i;
    if(stress<reserve&&firstStressBelowReserve===null)firstStressBelowReserve=i;
    if(scheduled<0n&&firstScheduledNegative===null)firstScheduledNegative=i;
    if(stress<0n&&firstStressNegative===null)firstStressNegative=i;
    const scheduledBeforeReceipts=scheduled;
    scheduled+=d.incoming;
    return {dayOffset:i,assumedReceiptsMinor:d.incoming.toString(),assumedPaymentsMinor:d.outgoing.toString(),
      scheduledBeforeReceiptsMinor:scheduledBeforeReceipts.toString(),scheduledEndMinor:scheduled.toString(),stressEndMinor:stress.toString()};
  });
  const result=(ending:bigint,min:bigint,first:number|null,negative:number|null)=>({
    endingMinor:ending.toString(),minimumMinor:min.toString(),firstBelowReserveDay:first,firstNegativeDay:negative,
    reserveShortfallMinor:(min<reserve?reserve-min:0n).toString()});
  return {status:'scenario' as const,scope,horizonDays:horizon,
    coverage:'selected_obligations_only' as const,startingOwnMinor:initial.toString(),reserveMinor:reserve.toString(),
    scenarios:{scheduledReceipts:result(scheduled,scheduledMin,firstScheduledBelowReserve,firstScheduledNegative),
      noReceipts:result(stress,stressMin,firstStressBelowReserve,firstStressNegative)},timeline,
    excluded:{overdueReceivablesMinor:overdueReceivables.toString(),undatedReceivablesMinor:undatedReceivables.toString(),
      laterReceivablesMinor:laterReceivables.toString(),laterPayablesMinor:laterPayables.toString(),
      transitReceivablesMinor:transitReceivables.toString(),transitPayablesMinor:transitPayables.toString(),
      overpaymentsMinor:excludedOverpayments.toString(),pendingOwnEvents,uncertainOwnObligations},
    assumedImmediate:{undatedPayablesMinor:undatedPayables.toString(),overduePayablesMinor:overduePayables.toString()},
    completeCashForecast:false as const,automaticFunding:false as const};
}
