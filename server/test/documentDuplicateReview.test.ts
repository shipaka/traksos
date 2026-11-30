import test from 'node:test';
import assert from 'node:assert/strict';
import { scanDocumentDuplicates, DOCUMENT_REVIEW_MAX_PAIRS, DOCUMENT_REVIEW_MAX_RECORDS } from '../src/domain/documentDuplicateReview.js';
import type { FinancialDocumentEvidence } from '../src/domain/documentDuplicateReview.js';

const row = (recordId: string, patch: Partial<FinancialDocumentEvidence> = {}): FinancialDocumentEvidence => ({
  scopeId: 'company-a', recordId, issuerId: 'issuer-a', recipientId: 'recipient-a',
  kind: 'invoice', number: '00042', issuedOn: '2026-11-29', currency: 'RUB',
  totalMinor: 12345, provider: null, verifiedRevisionOf: null, ...patch,
});
const scan = (...rows: FinancialDocumentEvidence[]) => scanDocumentDuplicates('company-a', rows);

test('same canonical business fields are probable, deterministic and not an automatic decision', () => {
  const a = row('a'), b = row('b');
  const result = scan(b, a);
  assert.deepEqual(result, scan(a, b));
  assert.equal(result.pairs[0].status, 'probable_duplicate');
  assert.deepEqual(result.pairs[0].recordIds, ['a', 'b']);
  assert.equal(result.pairs[0].reviewId.length, 64);
  assert.equal(JSON.stringify(result).includes('issuer-a'), false);
});

test('one kopeck difference, reused number on another date, or another currency require review', () => {
  for (const patch of [{ totalMinor: 12346 }, { issuedOn: '2026-11-30' }, { currency: 'EUR' }]) {
    assert.equal(scan(row('a'), row('b', patch)).pairs[0].status, 'conflicting_evidence');
  }
});

test('different issuer, recipient, kind or a distinct exact number is not a business match', () => {
  for (const patch of [{ issuerId: 'issuer-b' }, { recipientId: 'recipient-b' }, { kind: 'act' }, { number: '42' }]) {
    assert.equal(scan(row('a'), row('b', patch)).matchedPairs, 0);
  }
});

test('same provider identity can expose conflicting parties, but namespaces do not mix', () => {
  const provider = { namespace: 'bank/account-a', documentId: 'external-1' };
  const a = row('a', { provider });
  assert.equal(scan(a, row('b', { provider, issuerId: 'issuer-b' })).pairs[0].status, 'conflicting_evidence');
  assert.equal(scan(a, row('b', { provider: { ...provider, namespace: 'bank/account-b' }, issuerId: 'issuer-b' })).matchedPairs, 0);
});

test('missing, fractional, unsafe or impossible fields are not treated as exact matches', () => {
  for (const patch of [{ totalMinor: null }, { totalMinor: 1.1 }, { totalMinor: Number.MAX_SAFE_INTEGER + 1 }, { issuedOn: '2026-02-30' }, { recipientId: null }]) {
    const result = scan(row('a'), row('b', patch));
    assert.equal(result.pairs[0].status, 'insufficient_evidence');
    assert.equal(result.incompleteRecords, 1);
  }
});

test('verified correction is separate from duplication; cyclic corrections are conflicting', () => {
  const revised = row('b', { verifiedRevisionOf: 'a', totalMinor: 12346 });
  assert.equal(scan(row('a'), revised).pairs[0].status, 'related_revision');
  assert.equal(scan(row('a', { verifiedRevisionOf: 'b' }), revised).pairs[0].status, 'conflicting_evidence');
  assert.equal(scan(row('a'), row('b', { verifiedRevisionOf: 'unrelated' })).pairs[0].status, 'probable_duplicate');
});

test('scope, canonical ID uniqueness and batch bounds fail closed', () => {
  assert.throws(() => scan(row('a'), row('b', { scopeId: 'other' })));
  assert.throws(() => scan(row('a'), row('a')));
  assert.throws(() => scan(...Array.from({ length: DOCUMENT_REVIEW_MAX_RECORDS + 1 }, (_, i) => row(String(i)))));
});

test('bounded output reports omitted matches and input order never affects the selected pairs', () => {
  const rows = Array.from({ length: 50 }, (_, i) => row(String(i)));
  const result = scan(...rows);
  assert.equal(result.matchedPairs, 1225);
  assert.equal(result.pairs.length, DOCUMENT_REVIEW_MAX_PAIRS);
  assert.equal(result.truncated, true);
  assert.deepEqual(result, scan(...rows.reverse()));
});
