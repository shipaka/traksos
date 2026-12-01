import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createSignedCounterpartySource, MAX_COUNTERPARTY_SIGNED_BYTES, type SignedCounterpartyPackage } from '../src/services/counterpartySignedEvidence.ts';
import type { CounterpartyCurrentCheck } from '../src/services/counterpartyCurrentAuthority.ts';
import type { CounterpartyRevisionFence } from '../src/services/counterpartyEvidenceRevision.ts';
import { createCounterpartySourceCollection } from '../src/services/counterpartySourceCollection.ts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const other = generateKeyPairSync('ed25519');
const lookup = { scopeId: 'org-a', counterpartyId: 'doc-1', buyerInn: '1234567890' };
const now = '2026-12-01T10:00:00.000Z';
const generatedAt = '2026-12-01T09:59:30.000Z';
const row = { evidenceId: 'ev-1', observedAt: '2026-12-01T09:59:00.000Z', values: { inn: '1234567890', legalName: 'Example' } };
const data = { format: 'traksos-counterparty-evidence-v2', sourceId: 'registry', keyId: 'key-1',
  generatedAt, revision: 1, lookup, coverage: 'complete', observations: [row] };
function signed(value: unknown, key = privateKey): SignedCounterpartyPackage {
  const payload = Buffer.from(JSON.stringify(value));
  return { payload, signature: sign(null, payload, key) };
}
function collector(pkg: SignedCounterpartyPackage | null, onRead?: () => void, revisionFence: CounterpartyRevisionFence = async () => true, currentAuthority: CounterpartyCurrentCheck = async () => true) {
  const source = createSignedCounterpartySource({ sourceId: 'registry', scopeId: 'org-a',
    keyId: 'key-1', publicKey, maxPackageAgeMs: 60_000, now: () => new Date(now),
    revisionFence, currentAuthority,
    async readPackage() { onRead?.(); return pkg; } });
  return createCounterpartySourceCollection({
    requiredFields: ['inn'], sources: [{ sourceId: 'registry', fields: ['inn'], maxAgeMs: 120_000 }],
  }, [source], 1);
}
const signal = () => new AbortController().signal;
test('signed evidence is collected and projected only to permitted fields', async () => {
  const result = await collector(signed(data))(lookup, signal());
  assert.equal(result.coverage, 'complete');
  assert.equal(result.observations[0]?.values.inn, lookup.buyerInn);
  assert.equal(result.observations[0]?.values.legalName, undefined);
});
test('partial coverage stays partial, unavailable stays unavailable', async () => {
  assert.equal((await collector(signed({ ...data, coverage: 'partial' }))(lookup, signal())).coverage, 'partial');
  assert.equal((await collector(signed({ ...data, coverage: 'unavailable', observations: [] }))(lookup, signal())).coverage, 'unavailable');
});
test('different signing key and tampered bytes are unavailable', async () => {
  const tampered = signed(data);
  tampered.payload[0] = tampered.payload[0]! ^ 1;
  for (const pkg of [signed(data, other.privateKey), tampered]) {
    assert.equal((await collector(pkg)(lookup, signal())).coverage, 'unavailable');
  }
});
test('scope is checked before retrieval; signed lookup substitution is rejected', async () => {
  let reads = 0;
  assert.equal((await collector(signed(data), () => reads++)({ ...lookup, scopeId: 'org-b' }, signal())).coverage, 'unavailable');
  assert.equal(reads, 0);
  for (const patch of [{ counterpartyId: 'doc-2' }, { buyerInn: '0000000000' }, { scopeId: 'org-b' }]) {
    assert.equal((await collector(signed({ ...data, lookup: { ...lookup, ...patch } }))(lookup, signal())).coverage, 'unavailable');
  }
});
test('old, future or wrongly identified envelopes and future observations fail closed', async () => {
  for (const patch of [
    { generatedAt: '2026-12-01T09:58:59.999Z' }, { generatedAt: '2026-12-01T10:00:00.001Z' },
    { keyId: 'other' }, { sourceId: 'other' },
    { observations: [{ ...row, observedAt: '2026-12-01T09:59:31.000Z' }] },
    { observations: [row, row] },
  ]) assert.equal((await collector(signed({ ...data, ...patch }))(lookup, signal())).coverage, 'unavailable');
});
test('oversized, malformed UTF-8, invalid values and absent package fail closed', async () => {
  const bad = Buffer.from([0xff, 0xfe]);
  const oversized = Buffer.alloc(MAX_COUNTERPARTY_SIGNED_BYTES + 1);
  for (const pkg of [null, { payload: bad, signature: sign(null, bad, privateKey) },
    { payload: oversized, signature: sign(null, oversized, privateKey) },
    signed({ ...data, observations: [{ ...row, values: { inn: 123 } }] })]) {
    assert.equal((await collector(pkg)(lookup, signal())).coverage, 'unavailable');
  }
});
test('aborted retrieval never becomes evidence', async () => {
  const ac = new AbortController();
  const result = await collector(signed(data), () => ac.abort())(lookup, ac.signal);
  assert.equal(result.coverage, 'unavailable');
  assert.deepEqual(result.observations, []);
});

test('valid signed unavailable advances fence and prevents earlier complete evidence', async () => {
  let high = 0;
  let digest = '';
  const fence: CounterpartyRevisionFence = async p => {
    if (p.revision < high || (p.revision === high && p.digest !== digest)) return false;
    high = p.revision; digest = p.digest; return true;
  };
  assert.equal((await collector(signed(data), undefined, fence)(lookup, signal())).coverage, 'complete');
  assert.equal((await collector(signed(data), undefined, fence)(lookup, signal())).coverage, 'complete');
  assert.equal((await collector(signed({ ...data, coverage: 'partial' }), undefined, fence)(lookup, signal())).coverage, 'unavailable');
  assert.equal((await collector(signed({ ...data, revision: 2, coverage: 'unavailable', observations: [] }), undefined, fence)(lookup, signal())).coverage, 'unavailable');
  assert.equal(high, 2);
  assert.equal((await collector(signed(data), undefined, fence)(lookup, signal())).coverage, 'unavailable');
});
test('malformed signed package cannot advance the fence; missing or failed fence denies evidence', async () => {
  let calls = 0;
  const fence: CounterpartyRevisionFence = async () => { calls++; return true; };
  for (const patch of [{ revision: 0 }, { revision: 1.5 }, { revision: Number.MAX_SAFE_INTEGER + 1 },
    { format: 'traksos-counterparty-evidence-v1' }, { observations: [{ ...row, values: { inn: 123 } }] },
    { coverage: 'unavailable' }]) {
    assert.equal((await collector(signed({ ...data, ...patch }), undefined, fence)(lookup, signal())).coverage, 'unavailable');
  }
  assert.equal(calls, 0);
  assert.equal((await collector(signed(data), undefined, async () => false)(lookup, signal())).coverage, 'unavailable');
  assert.equal((await collector(signed(data), undefined, async () => { throw Error('store unavailable'); })(lookup, signal())).coverage, 'unavailable');
});
test('abort while waiting for the durable fence denies the returned observation', async () => {
  const ac = new AbortController();
  const result = await collector(signed(data), undefined, async () => { ac.abort(); return true; })(lookup, ac.signal);
  assert.equal(result.coverage, 'unavailable');
});

test('current authority is required before durable mutation and after acknowledgement', async () => {
  let writes = 0;
  let checks = 0;
  const fence: CounterpartyRevisionFence = async () => { writes++; return true; };
  assert.equal((await collector(signed(data), undefined, fence, async () => false)(lookup, signal())).coverage, 'unavailable');
  assert.equal(writes, 0);
  assert.equal((await collector(signed(data), undefined, fence, async p => {
    assert.equal(p.revision, 1);
    assert.match(p.keyFingerprint, /^[a-f0-9]{64}$/);
    return ++checks === 1;
  })(lookup, signal())).coverage, 'unavailable');
  assert.equal(writes, 1);
  assert.equal(checks, 2);
});
test('successful current checks bracket the fence; thrown authority never exposes data', async () => {
  const events: string[] = [];
  const result = await collector(signed(data), undefined,
    async () => { events.push('fence'); return true; },
    async () => { events.push('authority'); return true; })(lookup, signal());
  assert.equal(result.coverage, 'complete');
  assert.deepEqual(events, ['authority','fence','authority']);
  assert.equal((await collector(signed(data), undefined, async () => true,
    async () => { throw Error('unavailable'); })(lookup, signal())).coverage, 'unavailable');
});
