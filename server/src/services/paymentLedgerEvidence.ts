import type { Queryable } from '../db/index.ts';

type LedgerSnapshot = {
  paymentId: string; orderId: string; provider: string; providerPaymentId: string | null;
  method: string; status: string; total: number; refunded: number;
  linkedRows: string; wrongOrderRows: string; clientDebitRows: string;
  wrongDebitRows: string; grossClientDebit: string; linkedBalance: string;
  unlinkedOrderRows: string;
};
type EvidenceStatus = 'unknown' | 'inconsistent' | 'internally_linked';
export type PaymentLedgerEvidence = {
  status: EvidenceStatus;
  reason: string;
  paymentId: string;
  orderId?: string;
  provider?: string;
  providerPaymentId?: string | null;
  grossRecordedMinor?: string;
  linkedBalanceMinor?: string;
  bankOutcomeConfirmed: false;
  bankNetExpectedMinor: null;
};

/** Internal read-only evidence, not a bank statement or settlement estimate.
 * Normal online order finalization can write order-level rows without a
 * payment_id. They must not be assigned to a specific payment by amount.
 * Gross recorded debit is never assumed equal to net bank settlement.
 */
export async function readPaymentLedgerEvidence(db: Queryable, paymentId: string): Promise<PaymentLedgerEvidence> {
  const p = await db.one<LedgerSnapshot>(`
    select p.id as "paymentId",p.order_id as "orderId",p.provider,
      p.provider_payment_id as "providerPaymentId",p.method,p.status,p.total,p.refunded_amount as refunded,
      l."linkedRows",l."wrongOrderRows",l."clientDebitRows",l."wrongDebitRows",
      l."grossClientDebit",l."linkedBalance",
      (select count(*)::text from ledger_entries o where o.order_id=p.order_id and o.payment_id is null
        and o.account='client' and o.kind='payment') as "unlinkedOrderRows"
    from payments p
    cross join lateral (
      select count(*)::text as "linkedRows",
        count(*) filter(where e.order_id is distinct from p.order_id)::text as "wrongOrderRows",
        count(*) filter(where e.account='client' and e.kind='payment')::text as "clientDebitRows",
        count(*) filter(where e.account='client' and e.kind='payment' and e.amount>=0)::text as "wrongDebitRows",
        coalesce(-sum(e.amount::numeric) filter(where e.account='client' and e.kind='payment'),0)::text as "grossClientDebit",
        coalesce(sum(e.amount::numeric),0)::text as "linkedBalance"
      from ledger_entries e where e.payment_id=p.id
    ) l where p.id=$1`,[paymentId]);
  const base = {paymentId,bankOutcomeConfirmed:false as const,bankNetExpectedMinor:null};
  if(!p)return {...base,status:'unknown',reason:'payment_missing'};
  const details={...base,orderId:p.orderId,provider:p.provider,providerPaymentId:p.providerPaymentId};
  if(p.status!=='captured'||p.refunded!==0)return {...details,status:'unknown',reason:'capture_or_refund_not_covered'};
  if(!Number.isSafeInteger(p.total)||p.total<=0)return {...details,status:'inconsistent',reason:'invalid_recorded_total'};
  const amounts={...details,grossRecordedMinor:p.grossClientDebit,linkedBalanceMinor:p.linkedBalance};
  // An explicit posting to another order is contradictory evidence even if
  // no client debit is available yet. Do not mask it as incomplete coverage.
  if(p.wrongOrderRows!=='0')
    return {...amounts,status:'inconsistent',reason:'linked_posting_mismatch'};
  if(p.linkedRows==='0'||p.clientDebitRows==='0')
    return {...details,status:'unknown',reason:p.unlinkedOrderRows!=='0'?'order_level_postings_not_allocated':'payment_postings_missing'};
  if(p.wrongDebitRows!=='0'||p.clientDebitRows!=='1'||
     BigInt(p.grossClientDebit)!==BigInt(p.total)||BigInt(p.linkedBalance)!==0n)
    return {...amounts,status:'inconsistent',reason:'linked_posting_mismatch'};
  return {...amounts,status:'internally_linked',reason:'recorded_gross_debit_only'};
}
