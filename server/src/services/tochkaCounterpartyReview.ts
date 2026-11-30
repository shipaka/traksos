import type { Db } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { reviewCounterparty, COUNTERPARTY_REVIEW_MAX_OBSERVATIONS,
  type AuthorityObservation, type CounterpartyReviewPolicy, type CounterpartySnapshot } from '../domain/counterpartyEvidence.ts';

import { decodeTochkaBuyerSnapshot } from '../payments/tochkaBuyerSnapshot.ts';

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
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readLocal(db: Db, actor: AuthUser, paymentId: string): Promise<LocalRow> {
  if (actor.status !== 'active' || !actor.roles.includes('admin')) throw forbidden();
  if (db.driver !== 'pg') throw bad('unsupported_driver', 'Проверка доступна только в PostgreSQL');
  if (!uuid.test(paymentId)) throw notFound();
  return db.tx(async q => {
    const admin = await q.one(
      "select id from users where id=$1 and status='active' and deleted_at is null"+
      " and 'admin'=any(roles) and (admin_preview_until is null or admin_preview_until>now()) for share", [actor.id]);
    if (!admin) throw forbidden();
    const row = await q.one<LocalRow>(`
      select d.payment_id::text as "paymentId", d.order_id::text as "orderId",
        o.client_id::text as "payerId", d.buyer_inn as "buyerInn", d.invoice_number as "invoiceNumber", d.snapshot_payer_id::text as "historicalPayerId",
        d.buyer_snapshot as "buyerSnapshot", d.buyer_snapshot::text as "snapshotIdentity"
      from tochka_invoice_documents d
      join payments p on p.id=d.payment_id and p.order_id=d.order_id
      join orders o on o.id=d.order_id
      where d.payment_id=$1 for share of d,p,o`, [paymentId]);
    if (!row) throw notFound('Счёт Точки не создавался');
    return row;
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
    if (!data || !['complete','partial','unavailable'].includes(data.coverage)
        || !Array.isArray(data.observations) || data.observations.length > COUNTERPARTY_REVIEW_MAX_OBSERVATIONS
        || data.coverage === 'unavailable') return unavailable();
    const allowed = new Set(deps.policy.sources.map(s => s.sourceId));
    if (data.observations.some(r => !r || !allowed.has(r.sourceId)
        || r.scopeId !== doc.scopeId || r.counterpartyId !== doc.counterpartyId)) return unavailable();
    return data;
  } catch {
    // No raw provider error or document details in API responses.
    return unavailable();
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

export async function readTochkaCounterpartyReview(db: Db, actor: AuthUser, paymentId: string,
  deps: TochkaCounterpartyReviewDeps) {
  if (!Number.isInteger(deps.readTimeoutMs) || deps.readTimeoutMs < 1 || deps.readTimeoutMs > 10000
      || !deps.policy.requiredFields.includes('inn'))
    throw new Error('Invalid counterparty review configuration');
  const before = await readLocal(db, actor, paymentId);
  const doc = snapshot(before);
  const data = await collect(deps, doc);
  // No DB locks held across evidence collection. Recheck live role and the
  // same historical document before releasing even the redacted projection.
  const after = await readLocal(db, actor, paymentId);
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
