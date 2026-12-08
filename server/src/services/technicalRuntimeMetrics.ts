// #336: opt-in Node process telemetry, without timer, storage or alert side effects.
// Metrics describe this process, NOT host/container resource limits.
import { performance } from 'node:perf_hooks';
import type { RiskSample } from '../domain/technicalRisk.ts';

export type RuntimeMetric = 'process_rss_bytes' | 'process_heap_used_bytes' | 'process_cpu_one_core_percent';
export type MissingReason = 'invalid_clock' | 'unavailable' | 'baseline_required' | 'counter_reset' | 'interval_gap';
export type RuntimeReading =
  | { metric: RuntimeMetric; sample: RiskSample; missing: null }
  | { metric: RuntimeMetric; sample: null; missing: MissingReason };

export interface RuntimeSnapshot {
  atMs: number;
  monotonicMs: number;
  rssBytes: number | null;
  heapUsedBytes: number | null;
  cpuMicros: number | null;
}

const validCounter = (n: number | null): n is number =>
  n !== null && Number.isSafeInteger(n) && n >= 0;

export function readNodeRuntimeSnapshot(): RuntimeSnapshot {
  let rssBytes: number | null = null;
  let heapUsedBytes: number | null = null;
  let cpuMicros: number | null = null;
  try {
    const memory = process.memoryUsage();
    rssBytes = memory.rss;
    heapUsedBytes = memory.heapUsed;
  } catch { /* Missing telemetry must not look like zero. */ }
  try {
    const cpu = process.cpuUsage();
    cpuMicros = cpu.user + cpu.system;
  } catch { /* No baseline across a failed read. */ }
  return { atMs: Date.now(), monotonicMs: performance.now(), rssBytes, heapUsedBytes, cpuMicros };
}

export class RuntimeMetricCollector {
  private previous: { monotonicMs: number; cpuMicros: number } | null = null;
  private lastAtMs: number | null = null;

  constructor(private readonly maxCpuIntervalMs: number) {
    if (!Number.isFinite(maxCpuIntervalMs) || maxCpuIntervalMs <= 0)
      throw new RangeError('invalid maximum CPU sampling interval');
  }

  // Call from a single instance; do not combine CPU baselines across workers.
  collect(input: RuntimeSnapshot = readNodeRuntimeSnapshot()): RuntimeReading[] {
    const missing = (metric: RuntimeMetric, reason: MissingReason): RuntimeReading =>
      ({ metric, sample: null, missing: reason });
    const present = (metric: RuntimeMetric, value: number): RuntimeReading =>
      ({ metric, sample: { atMs: input.atMs, value }, missing: null });
    const metrics: RuntimeMetric[] = ['process_rss_bytes', 'process_heap_used_bytes', 'process_cpu_one_core_percent'];
    if (!validCounter(input.atMs) || !Number.isFinite(input.monotonicMs) || input.monotonicMs < 0 ||
        (this.lastAtMs !== null && input.atMs <= this.lastAtMs)) {
      this.previous = null;
      return metrics.map(metric => missing(metric, 'invalid_clock'));
    }
    this.lastAtMs = input.atMs;
    const readings: RuntimeReading[] = [
      validCounter(input.rssBytes) ? present('process_rss_bytes', input.rssBytes) : missing('process_rss_bytes', 'unavailable'),
      validCounter(input.heapUsedBytes) ? present('process_heap_used_bytes', input.heapUsedBytes) : missing('process_heap_used_bytes', 'unavailable')
    ];
    const metric = 'process_cpu_one_core_percent';
    const previous = this.previous;
    if (!validCounter(input.cpuMicros)) {
      this.previous = null;
      return [...readings, missing(metric, 'unavailable')];
    }
    this.previous = { monotonicMs: input.monotonicMs, cpuMicros: input.cpuMicros };
    if (!previous) return [...readings, missing(metric, 'baseline_required')];
    const elapsedMs = input.monotonicMs - previous.monotonicMs;
    const delta = input.cpuMicros - previous.cpuMicros;
    if (elapsedMs <= 0 || delta < 0) return [...readings, missing(metric, 'counter_reset')];
    if (elapsedMs > this.maxCpuIntervalMs) return [...readings, missing(metric, 'interval_gap')];
    const percent = delta / elapsedMs / 10; // microseconds / milliseconds / 10 = percent of one core
    return [...readings, Number.isFinite(percent) ? present(metric, percent) : missing(metric, 'unavailable')];
  }
}
