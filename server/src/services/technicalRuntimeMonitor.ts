// #336: opt-in, single-process lifecycle for synchronous Node telemetry.
// Constructing the monitor does not start it. The deployment owner must wire
// start/stop to the server lifecycle; no DB, notification or network effects.
import type { RiskPolicy } from '../domain/technicalRisk.ts';
import { TechnicalMetricHistory } from './technicalMetricHistory.ts';
import { RuntimeMetricCollector, readNodeRuntimeSnapshot, type RuntimeMetric, type RuntimeSnapshot } from './technicalRuntimeMetrics.ts';

export type RuntimeSchedule = (tick: () => void, intervalMs: number) => () => void;
const nodeSchedule: RuntimeSchedule = (tick, intervalMs) => {
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
};

export interface RuntimeMonitorOptions {
  intervalMs: number;
  maxCpuIntervalMs: number;
  maxEntriesPerMetric: number;
  retentionMs: number;
}
export class TechnicalRuntimeMonitor {
  private collector: RuntimeMetricCollector;
  private readonly history: TechnicalMetricHistory;
  private running = false;
  private collecting = false;
  private generation = 0;
  private cancel: (() => void) | null = null;
  private lastBatch: 'none' | 'recorded' | 'failed' = 'none';
  private readonly options: RuntimeMonitorOptions;

  constructor(options: RuntimeMonitorOptions,
    private readonly read: () => RuntimeSnapshot = readNodeRuntimeSnapshot,
    private readonly schedule: RuntimeSchedule = nodeSchedule) {
    if (!Number.isSafeInteger(options.intervalMs) || options.intervalMs < 1 || options.intervalMs > 2_147_483_647 ||
        options.maxCpuIntervalMs < options.intervalMs)
      throw new RangeError('invalid monitor cadence');
    this.options = { ...options };
    this.collector = new RuntimeMetricCollector(options.maxCpuIntervalMs);
    this.history = new TechnicalMetricHistory(options.maxEntriesPerMetric, options.retentionMs);
  }
  private resetSeries() {
    this.collector = new RuntimeMetricCollector(this.options.maxCpuIntervalMs);
    this.history.reset();
  }
  private tick(generation: number) {
    if (!this.running || this.generation !== generation || this.collecting) return;
    this.collecting = true;
    try {
      const input = this.read();
      if (!this.running || this.generation !== generation) return;
      this.history.record(input.atMs, this.collector.collect(input));
      this.lastBatch = 'recorded'; // A recorded batch can still contain missing metrics.
    } catch {
      if (this.running && this.generation === generation) {
        this.resetSeries();
        this.lastBatch = 'failed';
      }
    } finally {
      this.collecting = false;
    }
  }
  start(): boolean {
    if (this.running || this.collecting) return false;
    this.resetSeries();
    this.lastBatch = 'none';
    const generation = ++this.generation;
    this.running = true;
    try {
      const cancel = this.schedule(() => this.tick(generation), this.options.intervalMs);
      if (!this.running || generation !== this.generation) {
        cancel();
        return false;
      }
      this.cancel = cancel;
    } catch (error) {
      this.running = false;
      this.resetSeries();
      throw error;
    }
    this.tick(generation);
    return this.running;
  }
  stop(): boolean {
    if (!this.running) return false;
    this.running = false;
    this.generation++;
    const cancel = this.cancel;
    this.cancel = null;
    this.resetSeries(); // volatile series only; restart cannot bridge downtime
    this.lastBatch = 'none';
    cancel?.();
    return true;
  }
  snapshot(metric: RuntimeMetric, policy: RiskPolicy, nowMs: number) {
    return { running: this.running, lastBatch: this.lastBatch,
      ...this.history.snapshot(metric, policy, nowMs) };
  }
}
