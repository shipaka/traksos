// #336: bounded, process-local history of trusted runtime measurements.
// Explicit missing readings break continuity; retention is by count and age.
// No storage, automatic thresholds, timer or notification side effects.
import { assessTechnicalRisk, type RiskAssessment, type RiskPolicy, type RiskSample } from '../domain/technicalRisk.ts';
import type { RuntimeMetric, RuntimeReading, MissingReason } from './technicalRuntimeMetrics.ts';

const METRICS: readonly RuntimeMetric[] = ['process_rss_bytes', 'process_heap_used_bytes', 'process_cpu_one_core_percent'];
const MISSING: readonly MissingReason[] = ['invalid_clock', 'unavailable', 'baseline_required', 'counter_reset', 'interval_gap'];
type Entry = { atMs: number; value: number | null; missing: MissingReason | null };
export interface MetricHistorySnapshot {
  metric: RuntimeMetric;
  readings: Entry[];
  latestMissing: MissingReason | null;
  assessment: RiskAssessment;
}
const validTime = (n: number) => Number.isSafeInteger(n) && n >= 0;

export class TechnicalMetricHistory {
  private readonly entries = new Map<RuntimeMetric, Entry[]>(METRICS.map(metric => [metric, []]));
  private lastAtMs: number | null = null;

  constructor(private readonly maxEntriesPerMetric: number, private readonly retentionMs: number) {
    if (!Number.isSafeInteger(maxEntriesPerMetric) || maxEntriesPerMetric < 1 || maxEntriesPerMetric > 10000 ||
        !validTime(retentionMs) || retentionMs === 0)
      throw new RangeError('invalid metric history bounds');
  }

  // A broken wall clock cannot be put in a trustworthy chronological series.
  // Drop this volatile history and require fresh samples rather than bridging the fault.
  reset(): void {
    for (const metric of METRICS) this.entries.set(metric, []);
    this.lastAtMs = null;
  }

  record(atMs: number, readings: readonly RuntimeReading[]): void {
    if (!validTime(atMs) || (this.lastAtMs !== null && atMs <= this.lastAtMs)) {
      this.reset();
      throw new RangeError('invalid or non-increasing metric timestamp; history reset');
    }
    if (readings.length !== METRICS.length) throw new RangeError('incomplete metric batch');
    const next = new Map<RuntimeMetric, Entry>();
    for (const reading of readings) {
      if (!METRICS.includes(reading.metric) || next.has(reading.metric))
        throw new RangeError('invalid or duplicate metric');
      if (reading.sample !== null) {
        const { atMs: measured, value } = reading.sample;
        if (measured !== atMs || !Number.isFinite(value) || value < 0 || reading.missing !== null)
          throw new RangeError('invalid metric measurement');
        next.set(reading.metric, { atMs, value, missing: null });
      } else {
        if (!MISSING.includes(reading.missing)) throw new RangeError('invalid missing reason');
        next.set(reading.metric, { atMs, value: null, missing: reading.missing });
      }
    }
    // Validate the whole batch before mutating any series.
    for (const metric of METRICS) {
      const series = this.entries.get(metric)!;
      series.push(next.get(metric)!);
      this.entries.set(metric, series.filter(e => atMs - e.atMs <= this.retentionMs).slice(-this.maxEntriesPerMetric));
    }
    this.lastAtMs = atMs;
  }

  snapshot(metric: RuntimeMetric, policy: RiskPolicy, nowMs: number): MetricHistorySnapshot {
    if (!METRICS.includes(metric) || !validTime(nowMs) || (this.lastAtMs !== null && nowMs < this.lastAtMs))
      throw new RangeError('invalid metric history query');
    const entries = this.entries.get(metric)!.filter(e => nowMs - e.atMs <= this.retentionMs);
    // Purge even if no new sample arrives; callers cannot mutate stored entries.
    this.entries.set(metric, entries);
    const samples: RiskSample[] = [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]!;
      if (entry.value === null) break;
      samples.push({ atMs: entry.atMs, value: entry.value });
    }
    return {
      metric, readings: entries.map(e => ({ ...e })),
      latestMissing: entries[entries.length - 1]?.missing ?? null,
      assessment: assessTechnicalRisk(samples.reverse(), policy, nowMs)
    };
  }
}
