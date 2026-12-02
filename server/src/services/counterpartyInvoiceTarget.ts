import type { Queryable } from '../db/index.ts';
import { decodeTochkaBuyerSnapshot } from '../payments/tochkaBuyerSnapshot.ts';

export interface CounterpartyInvoiceTargetRow {
  paymentId: string; orderId: string; payerId: string; buyerInn: string; invoiceNumber: string;
  historicalPayerId: string | null; buyerSnapshot: unknown; snapshotIdentity: string | null;
}

/** Existing document/order/payment records only. Must use the caller's transaction
 * after locking the recipient user/session; this function grants no authority. */
export function readLockedCounterpartyInvoiceTarget(q: Queryable, paymentId: string): Promise<CounterpartyInvoiceTargetRow | null> {
  return q.one<CounterpartyInvoiceTargetRow>(`
    select d.payment_id::text as "paymentId", d.order_id::text as "orderId",
      o.client_id::text as "payerId", d.buyer_inn as "buyerInn", d.invoice_number as "invoiceNumber", d.snapshot_payer_id::text as "historicalPayerId",
      d.buyer_snapshot as "buyerSnapshot", d.buyer_snapshot::text as "snapshotIdentity"
    from tochka_invoice_documents d
    join payments p on p.id=d.payment_id and p.order_id=d.order_id
    join orders o on o.id=d.order_id
    where d.payment_id=$1 for share of d,p,o`, [paymentId]);
}

/** A missing legacy snapshot is permitted for partial comparison, not for
 * asserting verified historical banking details. Corrupt snapshots deny access. */
export function validCounterpartyInvoiceTarget(row: CounterpartyInvoiceTargetRow): boolean {
  if (!/^\d{10}(?:\d{2})?$/.test(row.buyerInn)) return false;
  if (row.buyerSnapshot == null) return row.snapshotIdentity === null;
  const captured = decodeTochkaBuyerSnapshot(row.buyerSnapshot);
  return row.snapshotIdentity !== null && !!captured && !!row.historicalPayerId &&
    captured.buyer.taxCode === row.buyerInn;
}
