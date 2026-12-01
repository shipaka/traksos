import { createHash } from "node:crypto";
import type { Db, Queryable } from "../db/index.ts";
import type { LtvEntry } from "../domain/customerLifetimeValue.ts";

/** Internal, deliberately narrow bridge to the existing order/payment/ledger.
 * Only one exact, independently reconciled invoice fee group is supported.
 * Never interprets a captured flag or a balanced ledger as actual bank money.
 */
export interface LinkedFeeRequest {
  paymentId: string;
  customerId: string;
  observedThrough: string; // inclusive closed MSK day
  recognitionRevision: string;
}
interface PaymentRow {
  paymentId: string; orderId: string; customerId: string;
  performerId: string | null; method: string; provider: string;
  status: string; total: string; refunded: string; paymentCount: string;
  todayMsk: string;
}
interface Posting {
  orderId: string | null; paymentId: string | null;
  account: string; kind: string; amount: string; performerId: string | null;
}
export interface LinkedFeeCandidate extends LinkedFeeRequest {
  orderId: string;
  currency: "RUB";
  grossMinor: string;
  feeMinor: string;
  groupDigest: string;
}
export interface LinkedFeeApproval extends LinkedFeeCandidate {
  outcome: "reconciled_real_bank_fee";
  recognizedOn: string;
  statementEvidenceId: string;
}
export interface LinkedFeeRecognition {
  // Must read a separate authoritative, immutable recognition/statement source
  // under the supplied transaction. No fixture, HTTP or financial side effect.
  approved(q: Queryable, candidate: Readonly<LinkedFeeCandidate>): Promise<LinkedFeeApproval | null>;
}
export type LinkedFeeResult = { status: "recognized"; entry: LtvEntry } |
  { status: "unavailable"; reason: "unsupported" | "unclosed_day" | "missing" |
    "unallocated_or_ambiguous" | "unconfirmed" };
const uuid = (s: string) => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const key = (s: string) => typeof s === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(s);
function validDate(s: string): boolean {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const n = Date.parse(s + "T00:00:00.000Z");
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === s;
}
function positive(s: string): boolean {
  return typeof s === "string" && /^[1-9][0-9]{0,17}$/.test(s);
}
function unavailable(reason: Extract<LinkedFeeResult, {status:"unavailable"}>["reason"]): LinkedFeeResult {
  return { status: "unavailable", reason };
}
export async function readLinkedFeeEvidence(
  db: Db, request: LinkedFeeRequest, recognition: LinkedFeeRecognition,
): Promise<LinkedFeeResult> {
  const scope = { ...request };
  if (!uuid(scope.paymentId) || !uuid(scope.customerId) || !validDate(scope.observedThrough) ||
      !key(scope.recognitionRevision)) throw new Error("invalid linked fee scope");
  if (db.driver !== "pg") return unavailable("unsupported");
  return db.tx(async q => {
    await q.query("set transaction isolation level repeatable read read only");
    const p = await q.one<PaymentRow>(`
      select p.id::text as "paymentId",p.order_id::text as "orderId",
        o.client_id::text as "customerId",o.performer_id::text as "performerId",
        p.method,p.provider,p.status,p.total::text as total,p.refunded_amount::text as refunded,
        (select count(*)::text from payments x where x.order_id=p.order_id) as "paymentCount",
        to_char(transaction_timestamp() at time zone 'Europe/Moscow','YYYY-MM-DD') as "todayMsk"
      from payments p join orders o on o.id=p.order_id
      where p.id=$1 and o.client_id=$2`, [scope.paymentId, scope.customerId]);
    if (!p || p.paymentId !== scope.paymentId || p.customerId !== scope.customerId) return unavailable("missing");
    if (!validDate(p.todayMsk) || scope.observedThrough >= p.todayMsk) return unavailable("unclosed_day");
    if (p.method !== "invoice" || p.provider !== "invoice" || p.status !== "captured" ||
        p.refunded !== "0" || !positive(p.total) || !uuid(p.orderId) ||
        p.performerId === null || !uuid(p.performerId) || p.paymentCount !== "1") {
      return unavailable("unsupported");
    }
    // Reject ANY extra order-level or payment-level postings, rather than
    // choosing a matching row by amount or silently allocating unlinked rows.
    const rows = await q.query<Posting>(`
      select order_id::text as "orderId",payment_id::text as "paymentId",
        account,kind,amount::text as amount,performer_id::text as "performerId"
      from ledger_entries where order_id=$1 or payment_id=$2 limit 4`, [p.orderId,p.paymentId]);
    if (rows.length !== 3 || rows.some(r => r.orderId !== p.orderId || r.paymentId !== p.paymentId)) {
      return unavailable("unallocated_or_ambiguous");
    }
    const client = rows.filter(r => r.account === "client" && r.kind === "payment" && r.performerId === null);
    const performer = rows.filter(r => r.account === "performer" && r.kind === "earning" && r.performerId === p.performerId);
    const fee = rows.filter(r => r.account === "platform" && r.kind === "fee" && r.performerId === null);
    if (client.length !== 1 || performer.length !== 1 || fee.length !== 1 ||
        client[0].amount !== "-" + p.total || !positive(performer[0].amount) || !positive(fee[0].amount) ||
        BigInt(performer[0].amount) + BigInt(fee[0].amount) !== BigInt(p.total)) {
      return unavailable("unallocated_or_ambiguous");
    }
    const candidate: LinkedFeeCandidate = {
      ...scope, orderId: p.orderId, currency: "RUB", grossMinor: p.total, feeMinor: fee[0].amount,
      groupDigest: createHash("sha256").update(JSON.stringify([
        "ltv-invoice-group-v1",p.paymentId,p.orderId,p.customerId,p.performerId,p.method,p.provider,p.status,
        p.total,p.refunded,client[0].amount,performer[0].amount,fee[0].amount,
      ])).digest("hex"),
    };
    const approved = await recognition.approved(q, Object.freeze({ ...candidate }));
    if (!approved || approved.outcome !== "reconciled_real_bank_fee" ||
        approved.paymentId !== candidate.paymentId || approved.orderId !== candidate.orderId ||
        approved.customerId !== candidate.customerId || approved.currency !== candidate.currency ||
        approved.observedThrough !== candidate.observedThrough ||
        approved.recognitionRevision !== candidate.recognitionRevision ||
        approved.groupDigest !== candidate.groupDigest || approved.grossMinor !== candidate.grossMinor ||
        approved.feeMinor !== candidate.feeMinor || !validDate(approved.recognizedOn) ||
        approved.recognizedOn > scope.observedThrough || !key(approved.statementEvidenceId)) {
      return unavailable("unconfirmed");
    }
    return { status: "recognized", entry: {
      id: "invoice-fee:" + candidate.paymentId, customerId: candidate.customerId,
      currency: candidate.currency, recognizedOn: approved.recognizedOn,
      kind: "platform_fee", minor: candidate.feeMinor,
    } };
  });
}
