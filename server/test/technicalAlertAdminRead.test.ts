import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import type { AuthUser } from '../src/http/router.ts';
import type { RiskAssessment } from '../src/domain/technicalRisk.ts';
import { TechnicalAlertAdminRead } from '../src/services/technicalAlertAdminRead.ts';
import { TechnicalAlertStore } from '../src/services/technicalAlertStore.ts';
import { TechnicalAlertDelivery } from '../src/services/technicalAlertDelivery.ts';

const policy = { recoveryForMs: 2000, recoveryMaxGapMs: 1000, reminderEveryMs: 5000 };
const risk = (at: number): RiskAssessment => ({level: 'critical', reason: 'critical_sustained',
  observed: 100, observedAtMs: at, threshold: 90, sustainedForMs: 2000});
const actor = (id: string, roles = ['admin']): AuthUser => ({
  id, roles, status: 'active', phone: '', name: null, owner_id: null
});
const forbidden = (e: unknown) => (e as {status?: number}).status === 403;

test('technical alerts require live admin role, not a stale or forged actor role', async () => {
  const t = await setup();
  try {
    const admin = await t.login('+79990000001');
    const client = await t.login('+79990001112', 'client');
    const reader = new TechnicalAlertAdminRead(t.db);
    assert.deepEqual((await reader.list(actor(admin.id), 1000, 1000, 10)).items, []);
    await assert.rejects(reader.list(actor(client.id, ['client']), 1000, 1000, 10), forbidden);
    await assert.rejects(reader.list(actor(client.id), 1000, 1000, 10), forbidden);
    await t.db.query("UPDATE users SET admin_preview_until=now()-interval '1 second' WHERE id=$1", [admin.id]);
    await assert.rejects(reader.list(actor(admin.id), 1000, 1000, 10), forbidden);
  } finally { await t.close(); }
});

test('read projection distinguishes stale telemetry and expired delivery without exposing attempt token', async () => {
  const t = await setup();
  try {
    const admin = await t.login('+79990000001');
    const id = randomUUID(), channel = randomUUID();
    const store = new TechnicalAlertStore(t.db);
    await store.evaluate(id, 'process_cpu_one_core_percent', risk(1000), 1000, policy);
    await store.evaluate(randomUUID(), 'process_cpu_one_core_percent', risk(2000), 2000, policy);
    const reader = new TechnicalAlertAdminRead(t.db);
    const list = await reader.list(actor(admin.id), 2000, 1000, 1);
    assert.equal(list.truncated, true);
    assert.equal(list.coverage, 'registered_series_only');
    assert.equal(list.items[0]?.health, 'critical');
    const delivery = new TechnicalAlertDelivery(t.db);
    await delivery.enqueue(channel, 1000, 10);
    const claim = (await delivery.claim(channel, 30000))!;
    await t.db.query("UPDATE technical_alert_delivery SET lease_until=clock_timestamp()-interval '1 second' WHERE attempt_token=$1", [claim.attemptToken]);
    const detail = await reader.detail(actor(admin.id), claim.seriesId, 5000, 1000, 10);
    assert.equal(detail.series.health, 'unknown');
    assert.equal(detail.series.severity, 'critical');
    assert.equal(detail.deliveries[0]?.status, 'unknown');
    assert.equal(detail.deliveries[0]?.expired, true);
    assert.equal(JSON.stringify(detail).includes(claim.attemptToken), false);
    assert.equal(detail.notices[0]?.kind, 'opened');
    await assert.rejects(reader.detail(actor(admin.id), randomUUID(), 5000, 1000, 10), (e: unknown) => (e as {status?: number}).status === 404);
  } finally { await t.close(); }
});
