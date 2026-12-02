import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import { requireCounterpartyInvoiceSessionHash, type CounterpartyInvoiceGrantRequest, type CounterpartyInvoiceGrantReader, type CounterpartyInvoiceGrant } from './counterpartyInvoiceAccess.ts';
import { readLockedCounterpartyInvoiceTarget, validCounterpartyInvoiceTarget } from './counterpartyInvoiceTarget.ts';

type Snapshot = { paymentId:string; orderId:string; payerId:string; buyerInn:string; invoiceNumber:string;
  historicalPayerId:string|null; snapshotIdentity:string|null };
const digest = (v:unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
/** Exact DB snapshot identity, not proof of legal ownership. Never expose digest to client. */
export function invoiceReviewSnapshotDigest(row: Readonly<Snapshot>): string {
  return digest(['traksos-invoice-review-v1', row.paymentId,row.orderId,row.payerId,row.buyerInn,
    row.invoiceNumber,row.historicalPayerId,row.snapshotIdentity]);
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash = /^[a-f0-9]{64}$/;
const MAX_EPOCH = 9223372036854775807n;
const epoch = (v:unknown, zero=false): v is string =>
  typeof v==='string' && (zero?/^(0|[1-9][0-9]{0,18})$/:/^[1-9][0-9]{0,18}$/).test(v) && BigInt(v)<=MAX_EPOCH;
function valid(r: Readonly<CounterpartyInvoiceGrantRequest>): boolean {
  return [r.actorId,r.paymentId,r.orderId,r.scopeId].every(v=>typeof v==='string'&&uuid.test(v)) &&
    typeof r.sessionHash==='string' && hash.test(r.sessionHash) &&
    typeof r.snapshotDigest==='string' && hash.test(r.snapshotDigest) &&
    r.counterpartyId==='tochka-invoice:'+r.paymentId;
}
function params(r: Readonly<CounterpartyInvoiceGrantRequest>): unknown[] {
  return [r.actorId,r.sessionHash,r.paymentId,r.orderId,r.scopeId,r.snapshotDigest];
}
function matches(r: Readonly<CounterpartyInvoiceGrantRequest>, row: CounterpartyInvoiceGrant): boolean {
  return row.actorId===r.actorId && row.sessionHash===r.sessionHash && row.paymentId===r.paymentId &&
    row.orderId===r.orderId && row.scopeId===r.scopeId && row.counterpartyId===r.counterpartyId &&
    row.snapshotDigest===r.snapshotDigest && epoch(row.epoch);
}
/** Internal read-only adapter for Q. Missing row is NOT a grant. */
export const readPgCounterpartyInvoiceGrant: CounterpartyInvoiceGrantReader = async(q,r)=>{
  if (!valid(r)) return null;
  const row=await q.one<CounterpartyInvoiceGrant>(`
    select actor_id::text as "actorId", session_hash as "sessionHash", payment_id::text as "paymentId",
      order_id::text as "orderId", scope_id::text as "scopeId", 'tochka-invoice:'||payment_id::text as "counterpartyId",
      snapshot_sha256 as "snapshotDigest", epoch::text
    from counterparty_invoice_review_grants
    where actor_id=$1 and session_hash=$2 and payment_id=$3 and order_id=$4 and scope_id=$5 and snapshot_sha256=$6
      and active and expires_at>clock_timestamp() for share
  `,params(r));
  return row && matches(r,row) ? row : null;
};
export interface InvoiceGrantCommand {
  target: CounterpartyInvoiceGrantRequest;
  expectedEpoch: string;
  action: 'issue'|'revoke';
  // Expiry is DB-clock checked; 15 minutes is a provisional maximum.
  expiresAt: string|null;
  approvalId: string;
}
export type InvoiceGrantApproval = (q:Queryable, command:Readonly<InvoiceGrantCommand>) =>
  Promise<{approvalId:string; commandDigest:string}|null>;
function instant(v:unknown): v is string {
  if(typeof v!=='string')return false;
  const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v;
}
export function invoiceGrantCommandDigest(c:Readonly<InvoiceGrantCommand>):string {
  return digest(['traksos-invoice-grant-command-v1',...params(c.target),c.target.counterpartyId,
    c.expectedEpoch,c.action,c.expiresAt,c.approvalId]);
}
/** Issue only to an exact live recipient and current canonical document.
 * The approval provider must independently authorize the decision maker and
 * consume the approval; these recipient checks cannot replace it. */
async function requireCurrentInvoiceGrantTarget(q:Queryable, r:Readonly<CounterpartyInvoiceGrantRequest>):Promise<void>{
  await requireCounterpartyInvoiceSessionHash(q,r.actorId,r.sessionHash);
  const row=await readLockedCounterpartyInvoiceTarget(q,r.paymentId);
  if(!row||row.paymentId!==r.paymentId||row.orderId!==r.orderId||
    (row.historicalPayerId??row.payerId)!==r.scopeId||
    invoiceReviewSnapshotDigest(row)!==r.snapshotDigest||!validCounterpartyInvoiceTarget(row))
    throw Error('Invoice grant target changed or unavailable');
}

/** Internal CAS writer only. Independent approval must lock canonical target,
 * validate authorized decision maker, current scope and consume a single-use
 * exact approval in the SAME transaction. No generic admin or HTTP grant API.
 * Failure throws so approval consumption and state mutation roll back together.
 */
export async function applyPgInvoiceGrant(db:Db, input:InvoiceGrantCommand, approve:InvoiceGrantApproval):Promise<string>{
  if(db.driver!=='pg'||typeof approve!=='function'||!valid(input.target)||!epoch(input.expectedEpoch,true)||
    BigInt(input.expectedEpoch)===MAX_EPOCH||typeof input.approvalId!=='string'||!uuid.test(input.approvalId)||
    !(input.action==='issue'&&instant(input.expiresAt)||input.action==='revoke'&&input.expiresAt===null&&input.expectedEpoch!=='0'))
    throw Error('Invalid invoice grant command');
  const c=Object.freeze({...input,target:Object.freeze({...input.target})});
  const d=invoiceGrantCommandDigest(c);
  const next=String(BigInt(c.expectedEpoch)+1n);
  return db.tx(async q=>{
    // Revocation must remain possible for an expired recipient or old snapshot.
    // The existing exact grant CAS and independent approval still fence it.
    if(c.action==='issue')await requireCurrentInvoiceGrantTarget(q,c.target);
    const approval=await approve(q,c);
    if(!approval||approval.approvalId!==c.approvalId||approval.commandDigest!==d)throw Error('Invoice grant approval required');
    if(c.action==='issue')await requireCurrentInvoiceGrantTarget(q,c.target);
    const p=[...params(c.target),c.expiresAt,c.approvalId,c.expectedEpoch,next];
    const row=c.expectedEpoch==='0'
      ? await q.one<{epoch:string}>(`
        insert into counterparty_invoice_review_grants
          (actor_id,session_hash,payment_id,order_id,scope_id,snapshot_sha256,active,expires_at,approval_id,epoch)
        select $1::uuid,$2,$3::uuid,$4::uuid,$5::uuid,$6,true,$7::timestamptz,$8::uuid,$10::bigint
        where $9::bigint=0 and $7::timestamptz>clock_timestamp() and $7::timestamptz<=clock_timestamp()+interval '15 minutes'
        on conflict (actor_id,session_hash,payment_id) do nothing returning epoch::text
      `,p)
      : await q.one<{epoch:string}>(`
        update counterparty_invoice_review_grants set order_id=$4,scope_id=$5,snapshot_sha256=$6,
          active=$11,expires_at=$7,approval_id=$8,epoch=$10,changed_at=clock_timestamp()
        where actor_id=$1 and session_hash=$2 and payment_id=$3 and epoch=$9::bigint
          and (($11::boolean and $7::timestamptz>clock_timestamp() and $7::timestamptz<=clock_timestamp()+interval '15 minutes')
            or (not $11::boolean and $7::timestamptz is null and order_id=$4 and scope_id=$5 and snapshot_sha256=$6))
        returning epoch::text
      `,[...p,c.action==='issue']);
    if(!row||row.epoch!==next)throw Error('Invoice grant changed or expired; reconcile before retry');
    return next;
  });
}
