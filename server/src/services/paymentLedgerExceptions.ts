import type { Db, Queryable } from '../db/index.ts';
import { readPaymentLedgerEvidence } from './paymentLedgerEvidence.ts';

/** Internal review only. The observation is produced from the canonical
 * snapshot, not supplied by a browser or an operator. No bank settlement
 * inference, ledger correction, payment execution or automatic closure.
 */
export async function observePaymentLedgerException(db:Db,paymentId:string) {
  return db.tx(q=>observePaymentLedgerExceptionInTransaction(q,paymentId));
}

export async function observePaymentLedgerExceptionInTransaction(q:Queryable,paymentId:string) {
    const observed=await readPaymentLedgerEvidence(q,paymentId);
    if(observed.status!=='inconsistent')
      return {observation:observed.status,caseRecorded:false};
    // Stable payment identity serializes concurrent reports for one case.
    // greatest prevents a slower transaction from moving last_seen backwards.
    await q.query(`insert into payment_ledger_exception_cases(payment_id)
      values($1) on conflict(payment_id) do update
        set last_seen_at=greatest(payment_ledger_exception_cases.last_seen_at,excluded.last_seen_at)`,[paymentId]);
    await q.query(`insert into payment_ledger_exception_evidence
      (payment_id,reason,gross_recorded_minor,linked_balance_minor)
      values($1,$2,$3,$4)
      on conflict(payment_id,reason,gross_recorded_minor,linked_balance_minor)
      do update set last_seen_at=greatest(payment_ledger_exception_evidence.last_seen_at,excluded.last_seen_at)`,
      [paymentId,observed.reason,observed.grossRecordedMinor??'',observed.linkedBalanceMinor??'']);
    return {observation:observed.status,caseRecorded:true};
}
