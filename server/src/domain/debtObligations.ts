// P9-16. Read-only projection over independently verified canonical evidence.
// NOT a ledger, bank statement, tax calculation or instruction to transfer money.
export type DebtDirection='receivable'|'payable';
export type DebtClass='own'|'transit';
export type DebtStatus='confirmed'|'pending'|'disputed';
export interface DebtScope {accountingKey:string;currency:string;asOfDay:string}
export interface Obligation {
  id:string;sourceKey:string;counterpartyKey:string;accountingKey:string;currency:string;
  direction:DebtDirection;funds:DebtClass;status:DebtStatus;
  recognizedDay:string;dueDay:string|null;principalMinor:string;
}
export interface DebtEvent {
  allocationKey:string;obligationId:string;accountingKey:string;currency:string;
  // Canonical allocation identity, not just bank transfer ID: one bank transfer
  // may be split by the authoritative source across several obligations.
  sequence:number;day:string;status:'confirmed'|'pending'|'disputed';
  kind:'principal_increase'|'principal_decrease'|'settlement'|'settlement_return';
  amountMinor:string;returnsAllocationKey?:string;
}
export interface DebtSnapshot {
  scope:DebtScope;
  // A trusted reader must independently establish complete inventory, legal
  // identity, attribution and allocation coverage at this cutoff.
  coverage:'complete'|'partial';
  obligations:readonly Obligation[];
  events:readonly DebtEvent[];
}
const key=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=200&&v.trim()===v;
const minor=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(v);
function day(v:unknown):number|null{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;
  const n=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v?n/86400000:null;
}
type Due='overdue'|'due_today'|'within_7'|'within_30'|'later'|'unknown_due'|'settled';
type UnknownReason='coverage_gap'|'invalid_input'|'scope_mismatch'|'duplicate_evidence'|'missing_obligation'|
  'invalid_allocation'|'source_limit';
function unknown(reason:UnknownReason){return {status:'unknown' as const,reason,totals:null,items:[]};}
type Bucket={outstanding:bigint;overdue:bigint;dueToday:bigint;within7:bigint;within30:bigint;
  later:bigint;unknownDue:bigint;overpayment:bigint;settled:bigint;pendingCount:number};
const bucket=():Bucket=>({outstanding:0n,overdue:0n,dueToday:0n,within7:0n,within30:0n,
  later:0n,unknownDue:0n,overpayment:0n,settled:0n,pendingCount:0});
function publicBucket(b:Bucket){
  return {outstandingMinor:b.outstanding.toString(),overdueMinor:b.overdue.toString(),dueTodayMinor:b.dueToday.toString(),
    within7Minor:b.within7.toString(),within30Minor:b.within30.toString(),laterMinor:b.later.toString(),
    unknownDueMinor:b.unknownDue.toString(),overpaymentMinor:b.overpayment.toString(),
    settledMinor:b.settled.toString(),pendingEventCount:b.pendingCount};
}
export function projectObligations(snapshot:DebtSnapshot){
  if(!snapshot||!snapshot.scope)return unknown('invalid_input');
  const scope=snapshot.scope,asOf=day(scope.asOfDay);
  if(!key(scope.accountingKey)||typeof scope.currency!=='string'||! /^[A-Z]{3}$/.test(scope.currency)||asOf===null||
    !Array.isArray(snapshot.obligations)||!Array.isArray(snapshot.events))return unknown('invalid_input');
  if(snapshot.coverage!=='complete')return unknown('coverage_gap');
  if(snapshot.obligations.length>20000||snapshot.events.length>100000)return unknown('source_limit');
  const sourceKeys=new Set<string>(),allocationKeys=new Set<string>();
  const byId=new Map<string,Obligation>(),eventsById=new Map<string,DebtEvent[]>();
  for(const o of snapshot.obligations as readonly Obligation[]){
    if(!o||!key(o.id)||!key(o.sourceKey)||!key(o.counterpartyKey)||!minor(o.principalMinor)||
      BigInt(o.principalMinor)===0n||!['receivable','payable'].includes(o.direction)||
      !['own','transit'].includes(o.funds)||!['confirmed','pending','disputed'].includes(o.status))
      return unknown('invalid_input');
    if(o.accountingKey!==scope.accountingKey||o.currency!==scope.currency)return unknown('scope_mismatch');
    const recognized=day(o.recognizedDay);
    if(recognized===null||recognized>asOf||(o.dueDay!==null&&day(o.dueDay)===null))return unknown('invalid_input');
    if(byId.has(o.id)||sourceKeys.has(o.sourceKey))return unknown('duplicate_evidence');
    byId.set(o.id,o);sourceKeys.add(o.sourceKey);eventsById.set(o.id,[]);
  }
  for(const e of snapshot.events as readonly DebtEvent[]){
    if(!e||!key(e.allocationKey)||!key(e.obligationId)||!minor(e.amountMinor)||BigInt(e.amountMinor)===0n||
      !Number.isSafeInteger(e.sequence)||e.sequence<1||!['confirmed','pending','disputed'].includes(e.status)||
      !['principal_increase','principal_decrease','settlement','settlement_return'].includes(e.kind)||
      (e.kind==='settlement_return'?!key(e.returnsAllocationKey):e.returnsAllocationKey!==undefined))
      return unknown('invalid_input');
    if(e.accountingKey!==scope.accountingKey||e.currency!==scope.currency)return unknown('scope_mismatch');
    if(allocationKeys.has(e.allocationKey))return unknown('duplicate_evidence');
    allocationKeys.add(e.allocationKey);
    const o=byId.get(e.obligationId);
    if(!o)return unknown('missing_obligation');
    const d=day(e.day);
    if(d===null||d>asOf||d<day(o.recognizedDay)!)return unknown('invalid_input');
    eventsById.get(o.id)!.push(e);
  }
  const totals={own:{receivable:bucket(),payable:bucket()},transit:{receivable:bucket(),payable:bucket()}};
  const items=[];
  let uncertainCount=0;
  for(const o of [...byId.values()].sort((a,b)=>a.id.localeCompare(b.id))){
    let principal=BigInt(o.principalMinor),settled=0n,pendingEventCount=0,lastSequence=0,lastDay=o.recognizedDay;
    const returns=new Map<string,bigint>();
    const events=eventsById.get(o.id)!.sort((a,b)=>a.sequence-b.sequence);
    for(const e of events){
      if(e.sequence<=lastSequence||e.day<lastDay)return unknown('invalid_allocation');
      lastSequence=e.sequence;lastDay=e.day;
      if(e.status!=='confirmed'){pendingEventCount++;continue;}
      const amount=BigInt(e.amountMinor);
      switch(e.kind){
        case 'principal_increase':principal+=amount;break;
        case 'principal_decrease':principal-=amount;if(principal<0n)return unknown('invalid_allocation');break;
        case 'settlement':settled+=amount;returns.set(e.allocationKey,amount);break;
        case 'settlement_return':{
          const available=returns.get(e.returnsAllocationKey!);
          if(available===undefined||amount>available)return unknown('invalid_allocation');
          returns.set(e.returnsAllocationKey!,available-amount);settled-=amount;break;
        }
      }
    }
    const balance=principal-settled;
    const outstanding=balance>0n?balance:0n,overpayment=balance<0n?-balance:0n;
    const due=day(o.dueDay);
    const distance=due===null?null:due-asOf;
    const maturity:Due=outstanding===0n?'settled':distance===null?'unknown_due':distance<0?'overdue':
      distance===0?'due_today':distance<=7?'within_7':distance<=30?'within_30':'later';
    // Unverified/contested claims never enter established debt totals.
    // Pending events do not reduce confirmed balances, but remain visible.
    if(o.status==='confirmed'){
      const b=totals[o.funds][o.direction];
      b.outstanding+=outstanding;b.overpayment+=overpayment;b.settled+=settled;b.pendingCount+=pendingEventCount;
      if(maturity==='overdue')b.overdue+=outstanding;
      if(maturity==='due_today')b.dueToday+=outstanding;
      if(maturity==='within_7')b.within7+=outstanding;
      if(maturity==='within_30')b.within30+=outstanding;
      if(maturity==='later')b.later+=outstanding;
      if(maturity==='unknown_due')b.unknownDue+=outstanding;
    }else uncertainCount++;
    items.push({id:o.id,counterpartyKey:o.counterpartyKey,direction:o.direction,funds:o.funds,status:o.status,
      dueDay:o.dueDay,principalMinor:principal.toString(),settledMinor:settled.toString(),
      outstandingMinor:outstanding.toString(),overpaymentMinor:overpayment.toString(),
      maturity,pendingEventCount,includedInConfirmedTotals:o.status==='confirmed'});
  }
  return {status:'complete' as const,scope,coverage:'canonical_snapshot_only' as const,
    totals:{own:{receivable:publicBucket(totals.own.receivable),payable:publicBucket(totals.own.payable)},
      transit:{receivable:publicBucket(totals.transit.receivable),payable:publicBucket(totals.transit.payable)}},
    uncertainCount,items,nettingApplied:false as const,revenueRecognized:false as const};
}
