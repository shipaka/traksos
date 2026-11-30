import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewCounterparty, COUNTERPARTY_REVIEW_MAX_OBSERVATIONS } from '../src/domain/counterpartyEvidence.js';
import type { AuthorityObservation, CounterpartySnapshot, CounterpartyReviewPolicy } from '../src/domain/counterpartyEvidence.js';

const snapshot: CounterpartySnapshot = {
  scopeId: 'company-a', counterpartyId: 'party-a', documentId: 'invoice-a',
  values: { inn: '1234567890', kpp: '123456789', legalName: 'Synthetic company',
    bankDetails: { bik: '123456789', account: '12345678901234567890' } },
};
const asOf = '2026-11-30T12:00:00.000Z';
const policy: CounterpartyReviewPolicy = {
  asOf, requiredFields: ['inn', 'kpp', 'legalName', 'bankDetails'],
  sources: [
    { sourceId: 'registry', fields: ['inn', 'kpp', 'legalName'], maxAgeMs: 86400000 },
    { sourceId: 'bank', fields: ['bankDetails'], maxAgeMs: 3600000 },
  ],
};
const row = (sourceId: string, patch: Partial<AuthorityObservation> = {}): AuthorityObservation => ({
  scopeId: snapshot.scopeId, counterpartyId: snapshot.counterpartyId, sourceId,
  evidenceId: sourceId + '-1', observedAt: asOf, values: { ...snapshot.values }, ...patch,
});
const review = (...rows: AuthorityObservation[]) => reviewCounterparty(snapshot, rows, policy, 'complete');

test('all required fields match fresh authorized evidence; output omits actual requisites', () => {
  const result = review(row('registry'), row('bank'));
  assert.equal(result.status, 'matched_evidence');
  assert.ok(result.fields.every(f => f.status === 'matched'));
  assert.equal(JSON.stringify(result).includes('123456789'), false);
  assert.deepEqual(result, review(row('bank'), row('registry')));
});
test('a registry is not automatically an authority for bank account details', () => {
  const result = review(row('registry'), row('unapproved'));
  assert.equal(result.status, 'requires_review');
  assert.equal(result.fields.find(f => f.field === 'bankDetails')?.status, 'missing_evidence');
});
test('stale evidence is not a match even if the requisites agree', () => {
  const result = review(row('registry'), row('bank', { observedAt: '2026-11-30T10:59:59.999Z' }));
  assert.equal(result.fields.find(f => f.field === 'bankDetails')?.status, 'stale_evidence');
  assert.equal(review(row('registry'), row('bank', { observedAt: '2026-11-30T11:00:00.000Z' })).status, 'matched_evidence');
});
test('fresh discrepancies and conflicting observations require review', () => {
  const mismatch = row('bank', { values: { bankDetails: { bik: '123456789', account: '12345678901234567891' } } });
  assert.equal(review(row('registry'), mismatch).fields[3].status, 'mismatch');
  assert.equal(review(row('registry'), row('bank'), { ...mismatch, evidenceId: 'bank-2' }).fields[3].status, 'conflicting');
});
test('required missing values fail closed; explicit policy may omit a nonapplicable KPP', () => {
  const missing = { ...snapshot, values: { ...snapshot.values, kpp: null } };
  const observations = [row('registry'), row('bank')];
  assert.equal(reviewCounterparty(missing, observations, policy, 'complete').fields[1].status, 'missing_document');
  assert.equal(reviewCounterparty(missing, observations, { ...policy, requiredFields: ['inn', 'legalName', 'bankDetails'] }, 'complete').status, 'matched_evidence');
});
test('scope, counterparty, duplicate evidence, future timestamps and capacity are enforced', () => {
  for (const patch of [{ scopeId: 'company-b' }, { counterpartyId: 'party-b' },
    { observedAt: '2026-11-30T12:00:00.001Z' }, { observedAt: '2026-02-30T12:00:00.000Z' }]) {
    assert.throws(() => review(row('registry', patch)));
  }
  assert.throws(() => review(row('registry'), row('registry')));
  assert.throws(() => review(...Array.from({ length: COUNTERPARTY_REVIEW_MAX_OBSERVATIONS + 1 }, (_, i) => row('registry', { evidenceId: String(i) }))));
  assert.throws(() => reviewCounterparty(snapshot, [], { ...policy, requiredFields: [] }, 'complete'));
  assert.throws(() => reviewCounterparty(snapshot, [], { ...policy, sources: [policy.sources[0], policy.sources[0]] }, 'complete'));
});
test('bank pair cannot be assembled from incomplete observations', () => {
  const result = review(row('registry'), row('bank', { values: { bankDetails: { bik: '123456789', account: '' } } }),
    row('bank', { evidenceId: 'bank-2', values: { bankDetails: { bik: '', account: '12345678901234567890' } } }));
  assert.equal(result.fields[3].status, 'missing_evidence');
});

test('partial or unavailable collection never reports a matched review', () => {
  for (const coverage of ['partial', 'unavailable'] as const) {
    const result = reviewCounterparty(snapshot, [row('registry'), row('bank')], policy, coverage);
    assert.equal(result.coverage, coverage);
    assert.equal(result.status, 'requires_review');
  }
});
