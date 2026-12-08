import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { TechnicalAlertStore } from '../src/services/technicalAlertStore.ts';
import { TechnicalAlertDelivery } from '../src/services/technicalAlertDelivery.ts';
import type { RiskAssessment } from '../src/domain/technicalRisk.ts';

const policy = { recoveryForMs: 2000, recoveryMaxGapMs: 1000, reminderEveryMs: 5000 };
const risk = (at: number): RiskAssessment => ({level: 'critical', reason: 'critical_sustained',
  observed: 100, observedAtMs: at, threshold: 90, sustainedForMs: 2000});
const metric = 'process_cpu_one_core_percent';

test('bounded channel enqueue is idempotent and excludes history before activation', async () => {
  const t = await setup();
  try {
    const store = new TechnicalAlertStore(t.db);
    for (const at of [1000, 2000, 3000]) await store.evaluate(randomUUID(), metric, risk(at), at, policy);
    const delivery = new TechnicalAlertDelivery(t.db);
    const a = randomUUID(), b = randomUUID();
    assert.equal(await delivery.enqueue(a, 2000, 1), 1);
    assert.equal(await delivery.enqueue(a, 2000, 1), 1);
    assert.equal(await delivery.enqueue(a, 2000, 1), 0);
    assert.equal(await delivery.enqueue(b, 3000, 10), 1);
    const claim = await delivery.claim(b, 30000);
    assert.equal(claim?.atMs, 3000);
    assert.equal(await delivery.claim(b, 30000), null);
    await assert.rejects(delivery.enqueue(a, -1, 1), RangeError);
    await assert.rejects(delivery.enqueue(a, 0, 1001), RangeError);
  } finally { await t.close(); }
});

test('concurrent claims reserve once and only the live attempt can record provider acceptance', async () => {
  const t = await setup();
  try {
    const channel = randomUUID(), series = randomUUID();
    await new TechnicalAlertStore(t.db).evaluate(series, metric, risk(1000), 1000, policy);
    const delivery = new TechnicalAlertDelivery(t.db);
    await delivery.enqueue(channel, 1000, 10);
    const claims = await Promise.all([delivery.claim(channel, 30000), delivery.claim(channel, 30000)]);
    const active = claims.filter(c => c !== null);
    assert.equal(active.length, 1);
    const claim = active[0]!;
    assert.equal(claim.seriesId, series);
    assert.equal(claim.kind, 'opened');
    assert.equal(await delivery.finish(randomUUID(), 'accepted'), false);
    assert.equal(await delivery.finish(claim.attemptToken, 'accepted'), true);
    assert.equal(await delivery.finish(claim.attemptToken, 'rejected'), false);
    assert.equal(await delivery.enqueue(channel, 1000, 10), 0);
    assert.equal(await delivery.claim(channel, 30000), null);
    const row = await t.db.one<{status: string}>('SELECT status FROM technical_alert_delivery WHERE attempt_token = $1', [claim.attemptToken]);
    assert.equal(row?.status, 'accepted');
  } finally { await t.close(); }
});

test('expired or ambiguous delivery stays unknown without automatic resend', async () => {
  const t = await setup();
  try {
    const channel = randomUUID();
    const store = new TechnicalAlertStore(t.db);
    for (const at of [1000, 2000]) await store.evaluate(randomUUID(), metric, risk(at), at, policy);
    const delivery = new TechnicalAlertDelivery(t.db);
    await delivery.enqueue(channel, 0, 10);
    const a = (await delivery.claim(channel, 30000))!;
    const b = (await delivery.claim(channel, 30000))!;
    await t.db.query("UPDATE technical_alert_delivery SET lease_until = clock_timestamp() - interval '1 second' WHERE attempt_token = $1", [a.attemptToken]);
    assert.equal(await delivery.finish(a.attemptToken, 'accepted'), false);
    assert.equal(await delivery.expire(1), 1);
    assert.equal(await delivery.expire(1), 0);
    assert.equal(await delivery.finish(b.attemptToken, 'unknown'), true);
    assert.equal(await delivery.finish(a.attemptToken, 'accepted'), false);
    assert.equal(await delivery.enqueue(channel, 0, 10), 0);
    assert.equal(await delivery.claim(channel, 30000), null);
    const rows = await t.db.query<{status: string}>('SELECT status FROM technical_alert_delivery WHERE channel_id = $1', [channel]);
    assert.deepEqual(rows.map(r => r.status), ['unknown', 'unknown']);
    await assert.rejects(delivery.claim(channel, 0), RangeError);
  } finally { await t.close(); }
});

test('current activation cutoff excludes previously queued older notices without deleting them', async () => {
  const t = await setup();
  try {
    const channel = randomUUID(), older = randomUUID(), current = randomUUID();
    const store = new TechnicalAlertStore(t.db);
    await store.evaluate(older, metric, risk(1000), 1000, policy);
    await store.evaluate(current, metric, risk(2000), 2000, policy);
    const delivery = new TechnicalAlertDelivery(t.db);
    assert.equal(await delivery.enqueue(channel, 1000, 10), 2);
    for(const invalid of [-1, NaN, Infinity, 1.5])
      await assert.rejects(delivery.claim(channel, 30000, invalid), RangeError);
    const claim = await delivery.claim(channel, 30000, 2000);
    assert.equal(claim?.seriesId, current);
    assert.equal(claim?.atMs, 2000);
    assert.equal(await delivery.finish(claim!.attemptToken, 'accepted'), true);
    assert.equal(await delivery.claim(channel, 30000, 2000), null);
    const rows = await t.db.query<{series_id:string;status:string}>(
      'SELECT series_id,status FROM technical_alert_delivery WHERE channel_id=$1', [channel]);
    assert.deepEqual(new Map(rows.map(r=>[r.series_id,r.status])),
      new Map([[older,'pending'],[current,'accepted']]));
    assert.equal(await delivery.enqueue(channel, 2000, 10), 0);
  } finally { await t.close(); }
});
