import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { TechnicalAlertStore } from '../src/services/technicalAlertStore.ts';
import type { RiskAssessment } from '../src/domain/technicalRisk.ts';

const metric = 'process_cpu_one_core_percent';
const policy = { recoveryForMs: 2000, recoveryMaxGapMs: 1000, reminderEveryMs: 5000 };
function risk(level: 'warning' | 'critical' | 'normal' | 'unknown', at: number): RiskAssessment {
  if (level === 'unknown') return {level, reason: 'stale', observed: null, observedAtMs: null, threshold: null, sustainedForMs: null};
  return {level, reason: level === 'warning' ? 'warning_sustained' : level === 'critical' ? 'critical_sustained' : 'below_threshold',
    observed: level === 'normal' ? 10 : 100, observedAtMs: at, threshold: 70, sustainedForMs: level === 'normal' ? null : 1000};
}
test('concurrent observations serialize to one opening intent, and restart preserves sequence', async () => {
  const t = await setup();
  try {
    const id = randomUUID();
    const store = new TechnicalAlertStore(t.db);
    const results = await Promise.all([store.evaluate(id, metric, risk('warning', 1000), 1000, policy),
      store.evaluate(id, metric, risk('warning', 1000), 1000, policy)]);
    assert.equal(results.flatMap(r => r.notices).length, 1);
    const restarted = new TechnicalAlertStore(t.db);
    const escalation = await restarted.evaluate(id, metric, risk('critical', 2000), 2000, policy);
    assert.deepEqual(escalation.notices.map(n => [n.sequence, n.kind]), [[2, 'escalated']]);
    assert.deepEqual((await restarted.listIntents(10)).intents.map(n => [n.sequence, n.kind]), [[1, 'opened'], [2, 'escalated']]);
    assert.equal((await restarted.listIntents(1)).truncated, true);
    await assert.rejects(restarted.evaluate(id, 'process_rss_bytes', risk('warning', 3000), 3000, policy), /conflicting alert series/);
  } finally { await t.close(); }
});
test('invalid transition rolls back state creation and failed outbox insert rolls back escalation', async () => {
  const t = await setup();
  try {
    const store = new TechnicalAlertStore(t.db);
    const id = randomUUID();
    await assert.rejects(store.evaluate(id, metric, risk('warning', 2000), 1000, policy), RangeError);
    assert.equal(await t.db.one('SELECT series_id FROM technical_alert_state WHERE series_id = $1', [id]), null);
    await store.evaluate(id, metric, risk('warning', 1000), 1000, policy);
    // Inject a conflicting sequence only in the disposable test database.
    await t.db.query(`INSERT INTO technical_alert_outbox (series_id, sequence, kind, severity, evaluated_at_ms)
      VALUES ($1, 2, 'reminder', 'warning', 1500)`, [id]);
    await assert.rejects(store.evaluate(id, metric, risk('critical', 2000), 2000, policy));
    const state = await t.db.one<{ severity: string; sequence: string }>('SELECT severity, sequence FROM technical_alert_state WHERE series_id = $1', [id]);
    assert.equal(state?.severity, 'warning');
    assert.equal(Number(state?.sequence), 1);
  } finally { await t.close(); }
});
test('unknown telemetry persists without falsely resolving risk; recovery creates distinct intents', async () => {
  const t = await setup();
  try {
    const store = new TechnicalAlertStore(t.db);
    const id = randomUUID();
    await store.evaluate(id, metric, risk('critical', 1000), 1000, policy);
    const lost = await store.evaluate(id, metric, risk('unknown', 2000), 2000, policy);
    assert.equal(lost.state.severity, 'critical');
    assert.equal((await store.evaluate(id, metric, risk('unknown', 3000), 3000, policy)).notices.length, 0);
    for (const at of [4000, 5000, 6000]) await store.evaluate(id, metric, risk('normal', at), at, policy);
    assert.deepEqual((await store.listIntents(10)).intents.map(n => n.kind), ['opened', 'telemetry_lost', 'telemetry_restored', 'recovered']);
    await assert.rejects(store.listIntents(1001), RangeError);
  } finally { await t.close(); }
});
