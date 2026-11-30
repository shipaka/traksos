import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeContactWindow, changeContactPreference, contactAdvice } from '../src/domain/orderContactPreference.ts';
const input = { start: '2026-12-01T10:00+03:00', end: '2026-12-01T12:00+03:00', timeZone: 'Europe/Moscow' };
const nowMs = Date.parse('2026-12-01T06:00:00Z');
const ctx = { isUrgent: false, editable: true, nowMs };
const first = () => {
  const result = changeContactPreference(null, { expectedRevision: 0, requestId: 'contact-001', window: input }, ctx);
  if (!result.ok) throw new Error(result.reason);
  return result.value;
};
test('explicit time zone, UTC normalization and half-open advisory interval', () => {
  const p = first();
  assert.equal(p.window?.startUtc, '2026-12-01T07:00:00.000Z');
  assert.equal(p.window?.endUtc, '2026-12-01T09:00:00.000Z');
  assert.equal(contactAdvice(false, p, nowMs).kind, 'upcoming');
  assert.equal(contactAdvice(false, p, Date.parse(p.window!.startUtc)).kind, 'within');
  assert.equal(contactAdvice(false, p, Date.parse(p.window!.endUtc)).kind, 'expired');
});
test('reject invalid civil dates, offset mismatch, extra fields and nonpositive intervals', () => {
  for (const candidate of [
    { ...input, start: '2026-02-30T10:00+03:00' },
    { ...input, start: '2026-12-01T10:00+02:00' },
    { ...input, start: '2026-12-01T10:00' },
    { ...input, timeZone: 'invalid/zone' },
    { ...input, end: input.start }, { ...input, secret: 'private' },
  ]) assert.equal(normalizeContactWindow(candidate), null);
});
test('DST gaps rejected and repeated hour selected using explicit offsets', () => {
  assert.equal(normalizeContactWindow({ start: '2026-03-29T02:30+01:00', end: '2026-03-29T04:00+02:00', timeZone: 'Europe/Stockholm' }), null);
  const x = normalizeContactWindow({ start: '2026-10-25T02:30+02:00', end: '2026-10-25T02:30+01:00', timeZone: 'Europe/Stockholm' });
  assert.equal(x?.startUtc, '2026-10-25T00:30:00.000Z');
  assert.equal(x?.endUtc, '2026-10-25T01:30:00.000Z');
});
test('latest revision retry, conflicting request, stale edit, and explicit removal', () => {
  const p = first();
  const edit = { expectedRevision: 0, requestId: 'contact-001', window: input };
  assert.deepEqual(changeContactPreference(p, edit, ctx), { ok: true, value: p, replay: true });
  assert.deepEqual(changeContactPreference(p, { ...edit, window: null }, ctx), { ok: false, reason: 'request_conflict' });
  assert.deepEqual(changeContactPreference(p, { ...edit, requestId: 'contact-002' }, ctx), { ok: false, reason: 'stale' });
  const result = changeContactPreference(p, { expectedRevision: 1, requestId: 'contact-002', window: null }, ctx);
  assert.deepEqual(result, { ok: true, replay: false, value: { revision: 2, requestId: 'contact-002', window: null } });
  if (result.ok) assert.equal(contactAdvice(false, result.value, nowMs).kind, 'none');
});
test('SOS bypasses old preferences; closed and already expired writes rejected', () => {
  const p = first();
  const change = { expectedRevision: 1, requestId: 'contact-002', window: input };
  assert.equal(contactAdvice(true, p, nowMs).kind, 'urgent');
  assert.deepEqual(changeContactPreference(p, change, { ...ctx, isUrgent: true }), { ok: false, reason: 'urgent' });
  assert.deepEqual(changeContactPreference(p, change, { ...ctx, editable: false }), { ok: false, reason: 'closed' });
  assert.deepEqual(changeContactPreference(p, change, { ...ctx, nowMs: Date.parse('2026-12-01T09:00Z') }), { ok: false, reason: 'invalid' });
});
