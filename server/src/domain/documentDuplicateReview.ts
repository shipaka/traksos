import { createHash } from 'node:crypto';

// Internal projection of canonical financial document records, never raw provider input.
export interface FinancialDocumentEvidence {
  scopeId: string;
  recordId: string;
  issuerId: string | null;
  recipientId: string | null;
  kind: string | null;
  number: string | null;
  issuedOn: string | null; // canonical document calendar date, not import date
  currency: string | null;
  totalMinor: number | null;
  provider: { namespace: string; documentId: string } | null;
  // Only from a verified canonical version/correction relationship.
  verifiedRevisionOf: string | null;
}

export type DocumentReviewReason =
  | 'same_provider_document' | 'same_business_identity'
  | 'conflicting_document_fields' | 'missing_document_fields'
  | 'verified_revision_relationship';
export type DocumentReviewStatus =
  | 'probable_duplicate' | 'conflicting_evidence' | 'insufficient_evidence' | 'related_revision';
export interface DocumentReviewPair {
  reviewId: string;
  recordIds: [string, string];
  status: DocumentReviewStatus;
  reasons: DocumentReviewReason[];
}

export const validDocumentIdentity = (s: unknown): s is string =>
  typeof s === 'string' && s.length > 0 && s.length <= 160 && s.trim() === s && !/[\x00-\x1f\x7f]/.test(s);
const validDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const time = Date.parse(s + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === s;
};
const exactAmount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);
const validCurrency = (s: unknown): s is string => typeof s === 'string' && /^[A-Z]{3}$/.test(s);
const providerValid = (p: FinancialDocumentEvidence['provider']) =>
  p !== null && validDocumentIdentity(p.namespace) && validDocumentIdentity(p.documentId);
const same = (a: unknown, b: unknown) => validDocumentIdentity(a) && validDocumentIdentity(b) && a === b;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export function documentFieldValues(d: FinancialDocumentEvidence): (string | number | null)[] {
  return [
    validDocumentIdentity(d.issuerId) ? d.issuerId : null,
    validDocumentIdentity(d.recipientId) ? d.recipientId : null,
    validDocumentIdentity(d.kind) ? d.kind : null,
    validDocumentIdentity(d.number) ? d.number : null,
    validDate(d.issuedOn) ? d.issuedOn : null,
    validCurrency(d.currency) ? d.currency : null,
    exactAmount(d.totalMinor) ? d.totalMinor : null,
  ];
}

export function compareDocumentEvidence(a: FinancialDocumentEvidence, b: FinancialDocumentEvidence): DocumentReviewPair | null {
  const x = documentFieldValues(a), y = documentFieldValues(b);
  const sameProvider = providerValid(a.provider) && providerValid(b.provider)
    && a.provider!.namespace === b.provider!.namespace && a.provider!.documentId === b.provider!.documentId;
  const sameIssuer = same(a.issuerId, b.issuerId);
  const sameRecipient = same(a.recipientId, b.recipientId);
  const sameNumber = same(a.number, b.number);
  // Numbers may repeat between issuers, recipients, and document kinds.
  const possibleBusinessIdentity = sameIssuer && sameNumber &&
    !(x[1] !== null && y[1] !== null && x[1] !== y[1]) &&
    !(x[2] !== null && y[2] !== null && x[2] !== y[2]);
  const related = sameIssuer && sameRecipient &&
    (a.verifiedRevisionOf === b.recordId || b.verifiedRevisionOf === a.recordId);
  if (!sameProvider && !possibleBusinessIdentity && !related) return null;
  const recordIds: [string, string] = [a.recordId, b.recordId].sort(order) as [string, string];
  const reviewId = createHash('sha256').update(JSON.stringify(['document-review-v1', a.scopeId, ...recordIds])).digest('hex');
  const reasons: DocumentReviewReason[] = [];
  if (sameProvider) reasons.push('same_provider_document');
  if (possibleBusinessIdentity) reasons.push('same_business_identity');
  // A verified, one-directional correction link is not a duplicate. A cyclic
  // link is a data conflict and must be reviewed instead.
  if (related) {
    if (a.verifiedRevisionOf === b.recordId && b.verifiedRevisionOf === a.recordId)
      return { reviewId, recordIds, status: 'conflicting_evidence', reasons: [...reasons, 'conflicting_document_fields'] };
    return { reviewId, recordIds, status: 'related_revision', reasons: [...reasons, 'verified_revision_relationship'] };
  }
  if (x.some((v, i) => v !== null && y[i] !== null && v !== y[i]))
    return { reviewId, recordIds, status: 'conflicting_evidence', reasons: [...reasons, 'conflicting_document_fields'] };
  if (x.includes(null) || y.includes(null))
    return { reviewId, recordIds, status: 'insufficient_evidence', reasons: [...reasons, 'missing_document_fields'] };
  return { reviewId, recordIds, status: 'probable_duplicate', reasons };
}

export const DOCUMENT_REVIEW_MAX_RECORDS = 250;
export const DOCUMENT_REVIEW_MAX_PAIRS = 1000;

export interface DocumentReviewScan {
  scannedRecords: number;
  incompleteRecords: number;
  pairs: DocumentReviewPair[];
  matchedPairs: number;
  truncated: boolean;
}

// Scope is provided by an authenticated server adapter. Reject mixed scopes
// and repeated canonical IDs; neither is evidence of a duplicate document.
// Results are deterministic and bounded; no mutation or automatic decision.
export function scanDocumentDuplicates(scopeId: string, input: readonly FinancialDocumentEvidence[]): DocumentReviewScan {
  if (!validDocumentIdentity(scopeId) || input.length > DOCUMENT_REVIEW_MAX_RECORDS)
    throw new Error('Invalid document review scope or batch size');
  const seen = new Set<string>();
  for (const row of input) {
    if (row.scopeId !== scopeId || !validDocumentIdentity(row.recordId) || seen.has(row.recordId))
      throw new Error('Invalid or repeated canonical document identity');
    seen.add(row.recordId);
  }
  const rows = [...input].sort((a, b) => order(a.recordId, b.recordId));
  const pairs: DocumentReviewPair[] = [];
  let matchedPairs = 0;
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const match = compareDocumentEvidence(rows[i], rows[j]);
      if (!match) continue;
      matchedPairs++;
      if (pairs.length < DOCUMENT_REVIEW_MAX_PAIRS) pairs.push(match);
    }
  }
  return {
    scannedRecords: rows.length,
    incompleteRecords: rows.filter(d => documentFieldValues(d).includes(null)).length,
    pairs, matchedPairs, truncated: matchedPairs > pairs.length,
  };
}
