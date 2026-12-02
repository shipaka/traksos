import { requireCounterpartyInvoiceSession, requireCounterpartyInvoiceGrant, type CounterpartyInvoiceGrantReader } from './counterpartyInvoiceAccess.ts';
import { invoiceReviewSnapshotDigest } from './counterpartyInvoiceGrantStore.ts';
import type { Db } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { reviewCounterparty, COUNTERPARTY_REVIEW_MAX_OBSERVATIONS,
  type AuthorityObservation, type CounterpartyReviewPolicy, type CounterpartySnapshot } from '../domain/counterpartyEvidence.ts';

import { decodeTochkaBuyerSnapshot } from '../payments/tochkaBuyerSnapshot.ts';
import { z } from 'zod';
import { counterpartySourceObservationSchema } from './counterpartySourceCollection.ts';

type LocalRow = { paymentId: string; orderId: string; payerId: string; buyerInn: string; invoiceNumber: string;
  historicalPayerId: string | null; buyerSnapshot: unknown; snapshotIdentity: string | null };
export type EvidenceCoverage = 'complete' | 'partial' | 'unavailable';
export interface LocalEvidenceResult {
  coverage: EvidenceCoverage;
  observations: readonly AuthorityObservation[];
}
export interface TochkaCounterpartyReviewDeps {
  now(): Date;
  // Policy is server configuration, not request-controlled.
  policy: Omit<CounterpartyReviewPolicy, 'asOf'>;
  // Only an authenticated, already-collected evidence store may be bound here.
  // Never send the full invoice or account profile to an external provider.
  readEvidence(input: { scopeId: string; counterpartyId: string; buyerInn: string },
    signal: AbortSignal): Promise<LocalEvidenceResult>;
  readTimeoutMs: number;
  readGrant: CounterpartyInvoiceGrantReader;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readLocal(db: Db, actor: AuthUser, paymentId: string, sessionToken: string,
  readGrant: CounterpartyInvoiceGrantReader): Promise<LocalRow & { grantEpoch: string }> {
  if (actor.status !== 'active' || !actor.roles.includes('admin')) throw forbidden();
  if (db.driver !== 'pg') throw bad('unsupported_driver', 'Проверка доступна только в PostgreSQL');
  if (!uuid.test(paymentId)) throw notFound();
  return db.tx(async q => {
    const sessionHash = await requireCounterpartyInvoiceSession(q, actor, sessionToken);
    const row = await q.one<LocalRow>(`
      select d.payment_id::text as "paymentId", d.order_id::text as "orderId",
        o.client_id::text as "payerId", d.buyer_inn as "buyerInn", d.invoice_number as "invoiceNumber", d.snapshot_payer_id::text as "historicalPayerId",
        d.buyer_snapshot as "buyerSnapshot", d.buyer_snapshot::text as "snapshotIdentity"
      from tochka_invoice_documents d
      join payments p on p.id=d.payment_id and p.order_id=d.order_id
      join orders o on o.id=d.order_id
      where d.payment_id=$1 for share of d,p,o`, [paymentId]);
    if (!row) throw forbidden();
    const grantEpoch = await requireCounterpartyInvoiceGrant(q, readGrant, {
      actorId: actor.id, sessionHash, paymentId: row.paymentId, orderId: row.orderId,
      scopeId: row.historicalPayerId ?? row.payerId, counterpartyId: 'tochka-invoice:'+row.paymentId,
      snapshotDigest: invoiceReviewSnapshotDigest(row),
    });
    snapshot(row); // validate only after exact document grant
    // Recheck the session clock after the independent grant lookup.
    await requireCounterpartyInvoiceSession(q, actor, sessionToken);
    return { ...row, grantEpoch };
  });
}
function snapshot(row: LocalRow): CounterpartySnapshot {
  // Document-scoped subject: the payer account is not proof of buyer identity.
  const captured = decodeTochkaBuyerSnapshot(row.buyerSnapshot);
  if (row.buyerSnapshot != null && (!captured || !row.historicalPayerId || captured.buyer.taxCode !== row.buyerInn))
    throw conflict('counterparty_snapshot_invalid','Исторические реквизиты требуют проверки');
  return { scopeId: row.historicalPayerId ?? row.payerId, counterpartyId: 'tochka-invoice:'+row.paymentId,
    documentId: row.paymentId, values: { inn: row.buyerInn,
      ...(captured ? { kpp: captured.buyer.kpp, legalName: captured.buyer.secondSideName } : {}) } };
  // Buyer accountId is stored verbatim, but its bank-account/BIK semantics
  // are not established by this integration; do not infer bank ownership.
}
const unavailable = (): LocalEvidenceResult => ({ coverage: 'unavailable', observations: [] });
const scopedObservation = counterpartySourceObservationSchema.extend({
  scopeId: z.string().min(1).max(160),
  counterpartyId: z.string().min(1).max(160),
  sourceId: z.string().min(1).max(160),
}).strict();
const evidenceResultSchema = z.object({
  coverage: z.enum(['complete','partial','unavailable']),
  observations: z.array(scopedObservation).max(COUNTERPARTY_REVIEW_MAX_OBSERVATIONS),
}).strict();

/** Parse into a fresh bounded object before the next asynchronous ACL read.
 * The collector is normally trusted composition, but never let malformed
 * or mutable adapter output silently become a comparison result.
 */
function copyEvidence(raw: LocalEvidenceResult, doc: CounterpartySnapshot,
  policy: TochkaCounterpartyReviewDeps['policy']): LocalEvidenceResult {
  if (!raw || !Array.isArray(raw.observations) ||
      raw.observations.length > COUNTERPARTY_REVIEW_MAX_OBSERVATIONS) return unavailable();
  const parsed = evidenceResultSchema.safeParse(raw);
  if (!parsed.success || parsed.data.coverage === 'unavailable') return unavailable();
  const rules = new Map(policy.sources.map(s => [s.sourceId, new Set<string>(s.fields)]));
  const seen = new Set<string>();
  for (const row of parsed.data.observations) {
    const fields = rules.get(row.sourceId);
    const identity = JSON.stringify([row.sourceId,row.evidenceId]);
    if (!fields || row.scopeId !== doc.scopeId || row.counterpartyId !== doc.counterpartyId ||
        seen.has(identity) || Object.keys(row.values).some(field => !fields.has(field)))
      return unavailable();
    seen.add(identity);
  }
  return parsed.data;
}
async function collect(deps: TochkaCounterpartyReviewDeps, doc: CounterpartySnapshot): Promise<LocalEvidenceResult> {
  if (!/^\d{10}(?:\d{2})?$/.test(doc.values.inn ?? '')) return unavailable();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timedOut = new Promise<LocalEvidenceResult>(resolve => {
      timer = setTimeout(() => { controller.abort(); resolve(unavailable()); }, deps.readTimeoutMs);
    });
    const data = await Promise.race([
      Promise.resolve().then(() => deps.readEvidence({
        scopeId: doc.scopeId, counterpartyId: doc.counterpartyId, buyerInn: doc.values.inn!,
      }, controller.signal)), timedOut,
    ]);
    return copyEvidence(data, doc, deps.policy);
  } catch {
    // No raw provider error or document details in API responses.
    return unavailable();
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

export async function readTochkaCounterpartyReview(db: Db, actor: AuthUser, paymentId: string,
  deps: TochkaCounterpartyReviewDeps, sessionToken: string) {
  if (!Number.isInteger(deps.readTimeoutMs) || deps.readTimeoutMs < 1 || deps.readTimeoutMs > 10000
      || !deps.policy.requiredFields.includes('inn') || typeof deps.readGrant !== 'function')
    throw new Error('Invalid counterparty review configuration');
  const before = await readLocal(db, actor, paymentId, sessionToken, deps.readGrant);
  const doc = snapshot(before);
  const data = await collect(deps, doc);
  // No DB locks held across evidence collection. Recheck live role and the
  // same historical document before releasing even the redacted projection.
  const after = await readLocal(db, actor, paymentId, sessionToken, deps.readGrant);
  if (before.grantEpoch !== after.grantEpoch) throw forbidden();
  if (before.payerId !== after.payerId || before.orderId !== after.orderId
      || before.buyerInn !== after.buyerInn || before.invoiceNumber !== after.invoiceNumber
      || before.historicalPayerId !== after.historicalPayerId || before.snapshotIdentity !== after.snapshotIdentity)
    throw conflict('counterparty_snapshot_changed', 'Документ изменился, повторите проверку');
  const policy = { ...deps.policy, asOf: deps.now().toISOString() };
  const missingHistoricalFields = (['inn','kpp','legalName','bankDetails'] as const)
    .filter(field => doc.values[field] == null || doc.values[field] === '');
  const snapshotCoverage = before.buyerSnapshot != null &&
    !missingHistoricalFields.some(field => policy.requiredFields.includes(field)) ? 'complete' : 'partial';
  let evidenceCoverage = data.coverage;
  let result: ReturnType<typeof reviewCounterparty>;
  try {
    result = reviewCounterparty(doc, data.observations, policy,
      snapshotCoverage === 'complete' ? data.coverage : 'partial');
  } catch {
    // Malformed source observations are not proof; a bad policy still fails.
    evidenceCoverage = 'unavailable';
    result = reviewCounterparty(doc, [], policy, 'partial');
  }
  // A matched review is only a comparison, never an authorization.
  return { ...result, source: 'tochka_local_invoice_journal' as const,
    snapshotCoverage, evidenceCoverage, missingHistoricalFields,
    paymentAuthorized: false as const, automaticCorrection: false as const };
}
