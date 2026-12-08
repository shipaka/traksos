// #336: atomic transition + durable notice intent. Internal trusted callers only.
// Stable series UUID must be provisioned per monitored resource, never per request.
import type { Db } from '../db/index.ts';
import { advanceTechnicalAlert, type AlertPolicy, type AlertState, type AlertNotice } from '../domain/technicalAlertLifecycle.ts';
import type { RiskAssessment } from '../domain/technicalRisk.ts';
import type { TechnicalMetric } from './technicalMetricStore.ts';

const metrics: readonly TechnicalMetric[] = ['process_rss_bytes', 'process_heap_used_bytes',
  'process_cpu_one_core_percent', 'filesystem_available_bytes', 'postgres_roundtrip_ms'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type StoredTime = string | number | null;
type StateRow = {
  metric: TechnicalMetric; severity: AlertState['severity']; telemetry: AlertState['telemetry'];
  last_evaluated_at_ms: StoredTime; last_observed_at_ms: StoredTime;
  normal_since_ms: StoredTime; last_risk_notice_at_ms: StoredTime; sequence: string | number;
};
function time(value: StoredTime): number | null { return value === null ? null : Number(value); }
function decode(row: StateRow): AlertState {
  return { severity: row.severity, telemetry: row.telemetry,
    lastEvaluatedAtMs: time(row.last_evaluated_at_ms), lastObservedAtMs: time(row.last_observed_at_ms),
    normalSinceMs: time(row.normal_since_ms), lastRiskNoticeAtMs: time(row.last_risk_notice_at_ms),
    sequence: Number(row.sequence) };
}
export class TechnicalAlertStore {
  constructor(private readonly db: Db) {}
  async evaluate(seriesId: string, metric: TechnicalMetric, assessment: RiskAssessment,
    nowMs: number, policy: AlertPolicy): Promise<{ state: AlertState; notices: AlertNotice[] }> {
    if (!uuid.test(seriesId) || !metrics.includes(metric)) throw new RangeError('invalid alert series');
    return this.db.tx(async q => {
      await q.query(`INSERT INTO technical_alert_state (series_id, metric)
        VALUES ($1, $2) ON CONFLICT (series_id) DO NOTHING`, [seriesId, metric]);
      const row = await q.one<StateRow>(`SELECT * FROM technical_alert_state
        WHERE series_id = $1 FOR UPDATE`, [seriesId]);
      if (!row || row.metric !== metric) throw new Error('conflicting alert series');
      const result = advanceTechnicalAlert(decode(row), assessment, nowMs, policy);
      const s = result.state;
      await q.query(`UPDATE technical_alert_state SET severity = $2, telemetry = $3,
        last_evaluated_at_ms = $4, last_observed_at_ms = $5, normal_since_ms = $6,
        last_risk_notice_at_ms = $7, sequence = $8 WHERE series_id = $1`,
        [seriesId, s.severity, s.telemetry, s.lastEvaluatedAtMs, s.lastObservedAtMs,
          s.normalSinceMs, s.lastRiskNoticeAtMs, s.sequence]);
      for (const n of result.notices) {
        await q.query(`INSERT INTO technical_alert_outbox (series_id, sequence, kind, severity, evaluated_at_ms)
          VALUES ($1, $2, $3, $4, $5)`, [seriesId, n.sequence, n.kind, n.severity, n.atMs]);
      }
      return result;
    });
  }

  // Read-only preview of immutable intents. No send, acknowledgement or claim.
  // Every returned item remains an intent, not a delivery receipt.
  async listIntents(limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('invalid outbox limit');
    const rows = await this.db.query<{ series_id: string; metric: TechnicalMetric; sequence: string;
      kind: AlertNotice['kind']; severity: AlertNotice['severity']; evaluated_at_ms: string }>(`
      SELECT o.series_id, s.metric, o.sequence, o.kind, o.severity, o.evaluated_at_ms
      FROM technical_alert_outbox o JOIN technical_alert_state s USING (series_id)
      ORDER BY o.created_at, o.series_id, o.sequence LIMIT $1`, [limit + 1]);
    return { truncated: rows.length > limit, intents: rows.slice(0, limit).map(r => ({
      seriesId: r.series_id, metric: r.metric, sequence: Number(r.sequence),
      kind: r.kind, severity: r.severity, atMs: Number(r.evaluated_at_ms)
    })) };
  }
}
