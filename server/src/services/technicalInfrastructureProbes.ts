// #336: opt-in, read-only infrastructure probes. Never accept paths from HTTP clients.
// A reporting deadline is not cancellation: keep the slot until actual I/O settles.
import { statfs } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import type { Queryable } from '../db/index.ts';

export type InfrastructureMetric = 'filesystem_available_bytes' | 'postgres_roundtrip_ms';
export type ProbeReading =
  | { metric: InfrastructureMetric; atMs: number; status: 'observed'; value: number }
  | { metric: InfrastructureMetric; atMs: number; status: 'busy' | 'timeout' | 'unavailable'; value: null };

export class BoundedInfrastructureProbe {
  private active: Promise<ProbeReading> | null = null;
  private sealed = false;
  constructor(private readonly metric: InfrastructureMetric, private readonly timeoutMs: number,
    private readonly read: () => Promise<number>, private readonly now = Date.now) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)
      throw new RangeError('invalid probe timeout');
  }
  get inFlight(): boolean { return this.active !== null; }

  // Prevent new I/O, then await the actual operation, not its reporting deadline.
  async sealAndDrain(): Promise<void> {
    this.sealed = true;
    await this.active;
  }

  async sample(): Promise<ProbeReading> {
    const absent = (status: 'busy' | 'timeout' | 'unavailable'): ProbeReading =>
      ({ metric: this.metric, atMs: this.now(), status, value: null });
    if (this.sealed) return absent('unavailable');
    if (this.active) return absent('busy');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const actual = Promise.resolve().then(() => this.read()).then(
      (value): ProbeReading => Number.isFinite(value) && value >= 0
        ? { metric: this.metric, atMs: this.now(), status: 'observed', value }
        : absent('unavailable'),
      () => absent('unavailable')
    ).finally(() => { this.active = null; });
    this.active = actual;
    try {
      return await Promise.race([actual, new Promise<ProbeReading>(resolve => {
        timer = setTimeout(() => resolve(absent('timeout')), this.timeoutMs);
      })]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}

// bavail excludes blocks reserved from ordinary users. The result describes
// the filesystem containing the configured path, not the entire server or DB volume.
export async function readFilesystemAvailableBytes(path: string): Promise<number> {
  const info = await statfs(path, { bigint: true });
  const bytes = info.bavail * info.bsize;
  if (info.bavail < 0n || info.bsize <= 0n || bytes > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('invalid filesystem capacity');
  return Number(bytes);
}

// Includes connection pool waiting and the trivial query roundtrip. A successful
// probe does not prove that all queries or transactions are healthy.
export async function readPostgresRoundtripMs(db: Pick<Queryable, 'one'>,
  monotonicNow = () => performance.now()): Promise<number> {
  const start = monotonicNow();
  const row = await db.one<{ ok: number }>('select 1 as ok');
  const elapsed = monotonicNow() - start;
  if (row?.ok !== 1 || !Number.isFinite(elapsed) || elapsed < 0)
    throw new Error('probe observation unavailable');
  return elapsed;
}
