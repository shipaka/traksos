import {projectObligations,type DebtSnapshot} from './debtObligations.ts';

// Bank proof comes only from the independently reconciled canonical source.
// A bank transaction may be split; allocation IDs, not amount matching, link it.
export interface BankTransferEvidence {
  transferKey:string;accountingKey:string;currency:string;day:string;
  flow:'incoming'|'outgoing';amountMinor:string;
  // Amount not attributed to the selected obligation inventory (e.g. another
  // canonical accounting purpose). Explicitly reconciled, never income by default.
  otherAllocationMinor:string;
}
export interface BankDebtAllocation {allocationKey:string;transferKey:string;amountMinor:string}
export interface BankDebtSnapshot {
  coverage:'complete'|'partial';
  transfers:readonly BankTransferEvidence[];
  allocations:readonly BankDebtAllocation[];
}
const key=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=200&&x.trim()===x;
const minor=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(x);
function validDay(s:unknown):s is string{
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(d)&&new Date(d).toISOString().slice(0,10)===s;
}
type Reason='bank_coverage_gap'|'invalid_bank_evidence'|'bank_scope_mismatch'|'duplicate_transfer'|
  'duplicate_bank_allocation'|'unmatched_bank_allocation'|'missing_bank_allocation'|'bank_amount_mismatch'|
  'bank_direction_mismatch'|'bank_date_mismatch'|'bank_source_limit';
const unknown=(reason:Reason)=>({status:'unknown' as const,reason,totals:null,items:[]});
/** Stronger gate for displaying factual bank settlement. A complete canonical
 * debt snapshot alone does not establish bank receipts; the caller must also
 * reconcile the authoritative bank inventory and its other allocations.
 * No external calls, writes, inferred matches or transaction execution.
 */
export function projectBankReconciledObligations(debt:DebtSnapshot,bank:BankDebtSnapshot){
  const projected=projectObligations(debt);
  if(projected.status!=='complete')return projected;
  if(!bank||bank.coverage!=='complete')return unknown('bank_coverage_gap');
  if(!Array.isArray(bank.transfers)||!Array.isArray(bank.allocations))return unknown('invalid_bank_evidence');
  if(bank.transfers.length>100000||bank.allocations.length>100000)return unknown('bank_source_limit');
  const scope=debt.scope;
  const transfers=new Map<string,BankTransferEvidence>();
  const totals=new Map<string,bigint>();
  for(const t of bank.transfers){
    if(!t||!key(t.transferKey)||!minor(t.amountMinor)||!minor(t.otherAllocationMinor)||
      BigInt(t.amountMinor)===0n||BigInt(t.otherAllocationMinor)>BigInt(t.amountMinor)||
      !['incoming','outgoing'].includes(t.flow)||!validDay(t.day)||t.day>scope.asOfDay)
      return unknown('invalid_bank_evidence');
    if(t.accountingKey!==scope.accountingKey||t.currency!==scope.currency)return unknown('bank_scope_mismatch');
    if(transfers.has(t.transferKey))return unknown('duplicate_transfer');
    transfers.set(t.transferKey,t);totals.set(t.transferKey,BigInt(t.otherAllocationMinor));
  }
  const obligations=new Map(debt.obligations.map(o=>[o.id,o]));
  const cash=new Map(debt.events.filter(e=>e.status==='confirmed'&&
    (e.kind==='settlement'||e.kind==='settlement_return')).map(e=>[e.allocationKey,e]));
  const seen=new Set<string>();
  for(const a of bank.allocations){
    if(!a||!key(a.allocationKey)||!key(a.transferKey)||!minor(a.amountMinor)||BigInt(a.amountMinor)===0n)
      return unknown('invalid_bank_evidence');
    if(seen.has(a.allocationKey))return unknown('duplicate_bank_allocation');
    const e=cash.get(a.allocationKey),t=transfers.get(a.transferKey);
    if(!e||!t)return unknown('unmatched_bank_allocation');
    if(a.amountMinor!==e.amountMinor)return unknown('bank_amount_mismatch');
    const o=obligations.get(e.obligationId)!;
    const incoming=(o.direction==='receivable')===(e.kind==='settlement');
    if(t.flow!==(incoming?'incoming':'outgoing'))return unknown('bank_direction_mismatch');
    // Only the canonical bank attribution date is accepted; no guessing a
    // tolerance window. The adapter handles delayed bank data before projection.
    if(t.day!==e.day)return unknown('bank_date_mismatch');
    const used=totals.get(t.transferKey)!+BigInt(a.amountMinor);
    if(used>BigInt(t.amountMinor))return unknown('bank_amount_mismatch');
    totals.set(t.transferKey,used);seen.add(a.allocationKey);
  }
  if(seen.size!==cash.size)return unknown('missing_bank_allocation');
  for(const t of transfers.values())if(totals.get(t.transferKey)!==BigInt(t.amountMinor))
    return unknown('bank_amount_mismatch');
  return {...projected,bankCoverage:'reconciled_selected_snapshot' as const,
    bankTransferCount:transfers.size,bankAllocationCount:seen.size};
}
