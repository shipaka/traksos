// Internal read-only projection. Source identity, scope and timestamps must
// come from authenticated server adapters, never a request body.
export const counterpartyFields = ['inn', 'kpp', 'legalName', 'bankDetails'] as const;
export type CounterpartyField = typeof counterpartyFields[number];
export type CounterpartyValues = {
  inn?: string | null;
  kpp?: string | null;
  legalName?: string | null;
  bankDetails?: { bik: string; account: string } | null;
};
export interface CounterpartySnapshot {
  scopeId: string;
  counterpartyId: string;
  documentId: string;
  values: CounterpartyValues;
}
export interface AuthorityObservation {
  scopeId: string;
  counterpartyId: string;
  sourceId: string;
  evidenceId: string;
  observedAt: string;
  values: CounterpartyValues;
}
export interface CounterpartyReviewPolicy {
  asOf: string;
  requiredFields: readonly CounterpartyField[];
  // Explicit field authority and freshness; no default provider or legal policy.
  sources: readonly { sourceId: string; fields: readonly CounterpartyField[]; maxAgeMs: number }[];
}
export type FieldReviewStatus = 'matched' | 'mismatch' | 'conflicting' | 'missing_document' | 'missing_evidence' | 'stale_evidence';
export interface FieldReview {
  field: CounterpartyField;
  status: FieldReviewStatus;
  evidence: { sourceId: string; evidenceId: string; observedAt: string }[];
}
const validId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 160 && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const time = (v: string): number => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)) return NaN;
  const n = Date.parse(v);
  return Number.isFinite(n) && new Date(n).toISOString() === v ? n : NaN;
};
const fieldValid = (f: unknown): f is CounterpartyField =>
  counterpartyFields.includes(f as CounterpartyField);
const validFields = (fields: readonly CounterpartyField[]) =>
  fields.length > 0 && fields.every(fieldValid) && new Set(fields).size === fields.length;
function canonicalValue(values: CounterpartyValues, field: CounterpartyField): string | null {
  const v = values[field];
  switch (field) {
    // Format only; identity and legal validity require authoritative evidence.
    case 'inn': return typeof v === 'string' && /^(?:\d{10}|\d{12})$/.test(v) ? v : null;
    case 'kpp': return typeof v === 'string' && /^\d{9}$/.test(v) ? v : null;
    case 'legalName': return typeof v === 'string' && v.length > 0 && v.length <= 500 &&
      v.trim() === v && !/[\x00-\x1f\x7f]/.test(v) ? v : null;
    case 'bankDetails': {
      // A bank/account pair must come from the same observation.
      const bank = values.bankDetails;
      return bank && typeof bank.bik === 'string' && /^\d{9}$/.test(bank.bik)
        && typeof bank.account === 'string' && /^\d{20}$/.test(bank.account)
        ? JSON.stringify([bank.bik, bank.account]) : null;
    }
  }
}
const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const COUNTERPARTY_REVIEW_MAX_OBSERVATIONS = 100;
export function reviewCounterparty(
  snapshot: CounterpartySnapshot,
  observations: readonly AuthorityObservation[],
  policy: CounterpartyReviewPolicy,
  coverage: 'complete' | 'partial' | 'unavailable',
): { documentId: string; asOf: string; coverage: 'complete' | 'partial' | 'unavailable'; status: 'matched_evidence' | 'requires_review'; fields: FieldReview[] } {
  const now = time(policy.asOf);
  if (!validId(snapshot.scopeId) || !validId(snapshot.counterpartyId) || !validId(snapshot.documentId)
      || !['complete', 'partial', 'unavailable'].includes(coverage)
      || !Number.isFinite(now) || !validFields(policy.requiredFields)
      || policy.sources.length > COUNTERPARTY_REVIEW_MAX_OBSERVATIONS
      || observations.length > COUNTERPARTY_REVIEW_MAX_OBSERVATIONS)
    throw new Error('Invalid counterparty review scope or policy');
  const sources = new Map<string, CounterpartyReviewPolicy['sources'][number]>();
  for (const source of policy.sources) {
    if (!validId(source.sourceId) || sources.has(source.sourceId) || !validFields(source.fields)
        || !Number.isSafeInteger(source.maxAgeMs) || source.maxAgeMs <= 0)
      throw new Error('Invalid counterparty authority policy');
    sources.set(source.sourceId, source);
  }
  const seen = new Set<string>();
  for (const row of observations) {
    const key = JSON.stringify([row.sourceId, row.evidenceId]);
    if (row.scopeId !== snapshot.scopeId || row.counterpartyId !== snapshot.counterpartyId
        || !validId(row.sourceId) || !validId(row.evidenceId) || seen.has(key)
        || !Number.isFinite(time(row.observedAt)) || time(row.observedAt) > now)
      throw new Error('Invalid or mixed counterparty evidence');
    seen.add(key);
  }
  const fields: FieldReview[] = counterpartyFields.filter(f => policy.requiredFields.includes(f)).map(field => {
    const expected = canonicalValue(snapshot.values, field);
    const relevant = observations.flatMap(row => {
      const rule = sources.get(row.sourceId);
      const value = canonicalValue(row.values, field);
      if (!rule || !rule.fields.includes(field) || value === null) return [];
      return [{ row, value, fresh: now - time(row.observedAt) <= rule.maxAgeMs }];
    });
    const fresh = relevant.filter(x => x.fresh);
    const evidence = (fresh.length ? fresh : relevant).map(({ row }) => ({
      sourceId: row.sourceId, evidenceId: row.evidenceId, observedAt: row.observedAt,
    })).sort((a, b) => compareText(a.sourceId, b.sourceId) || compareText(a.evidenceId, b.evidenceId));
    let status: FieldReviewStatus;
    if (expected === null) status = 'missing_document';
    else if (!fresh.length) status = relevant.length ? 'stale_evidence' : 'missing_evidence';
    else if (new Set(fresh.map(x => x.value)).size > 1) status = 'conflicting';
    else status = fresh[0].value === expected ? 'matched' : 'mismatch';
    return { field, status, evidence };
  });
  return { documentId: snapshot.documentId, asOf: policy.asOf, coverage,
    status: coverage === 'complete' && fields.every(f => f.status === 'matched') ? 'matched_evidence' : 'requires_review', fields };
}
