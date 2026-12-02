import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings } from '../src/domain/defaults.ts';
import { estimate } from '../src/domain/pricing.ts';
import { issueConsultSpecialtyQuote, validateConsultSpecialtyConsent, type ConsultConsent } from '../src/domain/consultSpecialtyQuote.ts';

const pricing = defaultSettings.pricing;
const scope = { clientId: 'owner-a', actorId: 'driver-a', vehicleId: 'truck-a' };
const tariff = { enabled: true, revision: 'r1', specialties: { electric: 90_000, air: 80_000 } };
const input = { id: 'quote-1', scope, specialty: 'electric', pricing, tariff, now: 1000, ttlMs: 2000 };
function fixture() {
  const quote = issueConsultSpecialtyQuote(input);
  assert.ok(quote);
  const consent: ConsultConsent = { quoteId: quote.id, specialty: quote.specialty, tariffRevision: quote.tariffRevision, total: quote.total, accepted: true };
  return { quote, consent, scope, pricing, tariff, now: 2000 };
}

test('specialty quotes use the existing fixed estimate without changing default pricing', () => {
  const { quote } = fixture();
  assert.equal(quote.total, 90_000);
  assert.equal(issueConsultSpecialtyQuote({ ...input, specialty: 'air' })?.total, 80_000);
  assert.equal(estimate(pricing, { service: 'consult', tier: 'pro', zoneId: 'ust', night: true, group: true }).callOut, 70_000);
});
test('disabled, unknown or inherited specialty cannot yield a quote', () => {
  assert.equal(issueConsultSpecialtyQuote({ ...input, tariff: { ...tariff, enabled: false } }), null);
  for (const specialty of ['unknown', 'constructor', '__proto__', '']) {
    assert.equal(issueConsultSpecialtyQuote({ ...input, specialty }), null);
  }
});
test('reject invalid tariff money, revision and expiry inputs', () => {
  for (const electric of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(issueConsultSpecialtyQuote({ ...input, tariff: { ...tariff, specialties: { electric } } }), null);
  }
  assert.equal(issueConsultSpecialtyQuote({ ...input, tariff: { ...tariff, revision: '' } }), null);
  assert.equal(issueConsultSpecialtyQuote({ ...input, ttlMs: 0 }), null);
  assert.equal(issueConsultSpecialtyQuote({ ...input, now: Number.MAX_SAFE_INTEGER }), null);
});
test('accept exact consent only against the original server quote', () => {
  const f = fixture();
  assert.equal(validateConsultSpecialtyConsent(f), 'accepted');
  for (const consent of [
    { ...f.consent, quoteId: 'other' },
    { ...f.consent, specialty: 'air' },
    { ...f.consent, total: 1 },
    { ...f.consent, tariffRevision: 'old' },
    { ...f.consent, accepted: false } as unknown as ConsultConsent,
  ]) assert.equal(validateConsultSpecialtyConsent({ ...f, consent }), 'requote');
});
test('owner, driver and vehicle scope cannot be substituted', () => {
  const f = fixture();
  for (const changed of [{ clientId: 'owner-b' }, { actorId: 'driver-b' }, { vehicleId: null }]) {
    assert.equal(validateConsultSpecialtyConsent({ ...f, scope: { ...scope, ...changed } }), 'requote');
  }
});
test('expired, backwards or invalid clock requires fresh consent', () => {
  const f = fixture();
  for (const now of [999, 3000, 3001, NaN]) assert.equal(validateConsultSpecialtyConsent({ ...f, now }), 'requote');
  assert.equal(validateConsultSpecialtyConsent({ ...f, now: 2999 }), 'accepted');
});
test('tariff change, disabling or removal invalidates consent even at equal price', () => {
  const f = fixture();
  for (const next of [
    { ...tariff, revision: 'r2' },
    { ...tariff, enabled: false },
    { ...tariff, specialties: { electric: 100_000 } },
    { ...tariff, specialties: {} },
  ]) assert.equal(validateConsultSpecialtyConsent({ ...f, tariff: next }), 'requote');
});
