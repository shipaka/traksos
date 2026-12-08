// #336: internal delivery reservations; no transport or automatic resend.
// A provider acceptance is not proof of human receipt. Unknown stays unknown
// until a separate trusted reconciliation workflow is implemented.
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/index.ts';
import type { AlertNotice } from '../domain/technicalAlertLifecycle.ts';
import type { TechnicalMetric } from './technicalMetricStore.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function requireUuid(value: string) {
  if (!uuid.test(value)) throw new RangeError('invalid delivery identity');
}
function requireLimit(limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('invalid delivery batch');
}
type ClaimRow = { channel_id: string; series_id: string; sequence: string; attempt_token: string;
  lease_until: unknown; metric: TechnicalMetric; kind: AlertNotice['kind'];
  severity: AlertNotice['severity']; evaluated_at_ms: string };
export type DeliveryOutcome = 'accepted' | 'rejected' | 'unknown';

export class TechnicalAlertDelivery {
  constructor(private readonly db: Db) {}

  // The caller supplies a trusted configured channel, not a user-input address.
  // Explicit lower time bound prevents accidental replay of all historical notices.
  async enqueue(channelId: string, notBeforeMs: number, limit: number): Promise<number> {
    requireUuid(channelId);
    requireLimit(limit);
    if (!Number.isSafeInteger(notBeforeMs) || notBeforeMs < 0) throw new RangeError('invalid delivery start');
    const rows = await this.db.query(`INSERT INTO technical_alert_delivery (channel_id, series_id, sequence)
      SELECT $1, o.series_id, o.sequence FROM technical_alert_outbox o
      WHERE o.evaluated_at_ms >= $2 AND NOT EXISTS (
        SELECT 1 FROM technical_alert_delivery d
        WHERE d.channel_id = $1 AND d.series_id = o.series_id AND d.sequence = o.sequence)
      ORDER BY o.created_at, o.series_id, o.sequence LIMIT $3
      ON CONFLICT (channel_id, series_id, sequence) DO NOTHING RETURNING sequence`,
      [channelId, notBeforeMs, limit]);
    return rows.length;
  }

  // Recheck the current channel start bound even for previously enqueued rows.
  // Older pending rows remain durable; this does not authorize replay or deletion.
  async claim(channelId: string, leaseMs: number, notBeforeMs = 0) {
    requireUuid(channelId);
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 3_600_000)
      throw new RangeError('invalid delivery lease');
    if (!Number.isSafeInteger(notBeforeMs) || notBeforeMs < 0) throw new RangeError('invalid delivery start');
    const token = randomUUID();
    const r = await this.db.one<ClaimRow>(`WITH candidate AS (
        SELECT d.channel_id, d.series_id, d.sequence
        FROM technical_alert_delivery d JOIN technical_alert_outbox o USING (series_id, sequence)
        WHERE d.channel_id = $1 AND d.status = 'pending' AND o.evaluated_at_ms >= $4
        ORDER BY o.created_at, d.series_id, d.sequence LIMIT 1 FOR UPDATE OF d SKIP LOCKED
      ), claimed AS (
        UPDATE technical_alert_delivery d SET status = 'sending', attempt_token = $2,
          lease_until = clock_timestamp() + ($3::double precision * interval '1 millisecond')
        FROM candidate c WHERE d.channel_id = c.channel_id AND d.series_id = c.series_id AND d.sequence = c.sequence
        RETURNING d.*
      )
      SELECT c.channel_id, c.series_id, c.sequence, c.attempt_token, c.lease_until,
        s.metric, o.kind, o.severity, o.evaluated_at_ms
      FROM claimed c JOIN technical_alert_outbox o USING (series_id, sequence)
      JOIN technical_alert_state s USING (series_id)`, [channelId, token, leaseMs, notBeforeMs]);
    return r ? { channelId: r.channel_id, seriesId: r.series_id, sequence: Number(r.sequence),
      attemptToken: r.attempt_token, leaseUntil: r.lease_until, metric: r.metric,
      kind: r.kind, severity: r.severity, atMs: Number(r.evaluated_at_ms) } : null;
  }

  // Only the exact live attempt may record an outcome. Late/duplicate reports
  // are rejected; a timed-out request may still have reached the provider.
  async finish(attemptToken: string, outcome: DeliveryOutcome): Promise<boolean> {
    requireUuid(attemptToken);
    if (!['accepted', 'rejected', 'unknown'].includes(outcome)) throw new RangeError('invalid delivery outcome');
    const row = await this.db.one(`UPDATE technical_alert_delivery SET status = $2,
      lease_until = NULL, finished_at = clock_timestamp()
      WHERE attempt_token = $1 AND status = 'sending' AND lease_until > clock_timestamp()
      RETURNING sequence`, [attemptToken, outcome]);
    return row !== null;
  }

  async expire(limit: number): Promise<number> {
    requireLimit(limit);
    const rows = await this.db.query(`WITH expired AS (
        SELECT channel_id, series_id, sequence FROM technical_alert_delivery
        WHERE status = 'sending' AND lease_until <= clock_timestamp()
        ORDER BY lease_until, channel_id, series_id, sequence LIMIT $1 FOR UPDATE SKIP LOCKED
      )
      UPDATE technical_alert_delivery d SET status = 'unknown', lease_until = NULL, finished_at = clock_timestamp()
      FROM expired e WHERE d.channel_id = e.channel_id AND d.series_id = e.series_id AND d.sequence = e.sequence
      RETURNING d.sequence`, [limit]);
    return rows.length;
  }
}
