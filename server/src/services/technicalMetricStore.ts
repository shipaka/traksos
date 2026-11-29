// #336: internal persistence for trusted technical samples. No public input or ACL.
// A run ID is generated per process start; do not reuse it across restarts.
import type { Db } from '../db/index.ts';
import type { RuntimeMetric, MissingReason } from './technicalRuntimeMetrics.ts';
import type { InfrastructureMetric } from './technicalInfrastructureProbes.ts';

export type TechnicalMetric = RuntimeMetric | InfrastructureMetric;
export type TechnicalSampleStatus = 'observed' | MissingReason | 'busy' | 'timeout';
export interface TechnicalSample {
  runId: string;
  metric: TechnicalMetric;
  observedAtMs: number;
  status: TechnicalSampleStatus;
  value: number | null;
}
const runtime = ['process_rss_bytes', 'process_heap_used_bytes', 'process_cpu_one_core_percent'];
const infrastructure = ['filesystem_available_bytes', 'postgres_roundtrip_ms'];
const byteMetrics = ['process_rss_bytes', 'process_heap_used_bytes', 'filesystem_available_bytes'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validateKey(runId: string, metric: TechnicalMetric) {
  if (!uuid.test(runId) || ![...runtime, ...infrastructure].includes(metric))
    throw new RangeError('invalid technical series');
}
function validate(sample: TechnicalSample) {
  validateKey(sample.runId, sample.metric);
  if (!Number.isSafeInteger(sample.observedAtMs) || sample.observedAtMs < 0)
    throw new RangeError('invalid measurement time');
  const statuses = ['observed', 'unavailable'];
  if (runtime.includes(sample.metric)) statuses.push('invalid_clock');
  if (sample.metric === 'process_cpu_one_core_percent') statuses.push('baseline_required', 'counter_reset', 'interval_gap');
  if (infrastructure.includes(sample.metric)) statuses.push('busy', 'timeout');
  if (!statuses.includes(sample.status)) throw new RangeError('invalid measurement status');
  if (sample.status === 'observed') {
    if (sample.value === null || !Number.isFinite(sample.value) || sample.value < 0 ||
      (byteMetrics.includes(sample.metric) && !Number.isSafeInteger(sample.value)))
      throw new RangeError('invalid observed value');
  } else if (sample.value !== null) throw new RangeError('missing observation cannot have value');
}
function boundedLimit(limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('invalid history limit');
}

export class TechnicalMetricStore {
  constructor(private readonly db: Db) {}
  async record(sample: TechnicalSample): Promise<'inserted' | 'duplicate'> {
    validate(sample);
    return this.db.tx(async q => {
      const args = [sample.runId, sample.metric, sample.observedAtMs, sample.status, sample.value];
      const added = await q.one<{ inserted: number }>(`
        INSERT INTO technical_metric_history (run_id, metric, observed_at_ms, status, value)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (run_id, metric, observed_at_ms) DO NOTHING RETURNING 1 AS inserted`, args);
      if (added) return 'inserted';
      const existing = await q.one<{ status: string; value: number | null }>(`
        SELECT status, value FROM technical_metric_history
        WHERE run_id = $1 AND metric = $2 AND observed_at_ms = $3 FOR SHARE`, args.slice(0, 3));
      if (!existing || existing.status !== sample.status || existing.value !== sample.value)
        throw new Error('conflicting technical observation');
      return 'duplicate';
    });
  }

  async recent(runId: string, metric: TechnicalMetric, limit: number) {
    validateKey(runId, metric);
    boundedLimit(limit);
    const rows = await this.db.query<{ observed_at_ms: string; stored_at: Date; status: TechnicalSampleStatus; value: number | null }>(`
      SELECT observed_at_ms, stored_at, status, value FROM technical_metric_history
      WHERE run_id = $1 AND metric = $2 ORDER BY observed_at_ms DESC LIMIT $3`, [runId, metric, limit + 1]);
    return { truncated: rows.length > limit, readings: rows.slice(0, limit).reverse().map(row => ({
      observedAtMs: Number(row.observed_at_ms), storedAt: row.stored_at,
      status: row.status, value: row.value
    })) };
  }

  // Caller supplies an approved retention interval. Use database receipt time,
  // not a possibly wrong process clock. Delete only a bounded batch per call.
  async purge(retentionMs: number, limit: number): Promise<number> {
    if (!Number.isSafeInteger(retentionMs) || retentionMs <= 0) throw new RangeError('invalid retention');
    boundedLimit(limit);
    const deleted = await this.db.query<{ deleted: number }>(`
      WITH expired AS (
        SELECT run_id, metric, observed_at_ms FROM technical_metric_history
        WHERE stored_at < now() - ($1::double precision * interval '1 millisecond')
        ORDER BY stored_at, run_id, metric, observed_at_ms
        LIMIT $2 FOR UPDATE SKIP LOCKED
      )
      DELETE FROM technical_metric_history h USING expired e
      WHERE h.run_id = e.run_id AND h.metric = e.metric AND h.observed_at_ms = e.observed_at_ms
      RETURNING 1 AS deleted`, [retentionMs, limit]);
    return deleted.length;
  }
}
