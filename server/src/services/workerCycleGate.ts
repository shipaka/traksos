import pg from 'pg';

// Stable database-local two-int advisory lock namespace. Do not renumber or
// derive keys from array order; old and new compatible instances must agree.
const namespace = 1414679379;
const keys = {
  orders: 1, auction: 2, orderSla: 3, noPerformerAlerts: 4,
  supportSla: 5, unilateralSla: 6, developerDelivery: 7, privacy: 8,
  insuranceReminders: 9, smsQuotaCleanup: 10, loginQuotaCleanup: 11,
  wsTicketCleanup: 12, diagnosticsCleanup: 13, gpsHistoryCleanup: 14,
  captureReconciliation: 15, cancellationReconciliation: 16,
  creationReconciliation: 17, holdReconciliation: 18,
} as const;
export type WorkerName = keyof typeof keys;
export type WorkerCycleResult =
  | { status: 'completed' }
  | { status: 'skipped'; reason: 'local_busy' | 'capacity' | 'remote_busy' }
  | { status: 'unavailable' }
  | { status: 'uncertain' };

/**
 * Cooperative overlap protection, not exactly-once delivery. Uses a separate
 * physical PostgreSQL session, never the application's retrying transaction
 * callback or pool. If a session dies, PostgreSQL releases its lock even if
 * an external side effect is still in flight. Durable intents, idempotency
 * and reconciliation must remain authoritative. Never automatically replay
 * an uncertain callback. Not suitable for a transaction-pooling proxy.
 */
export class WorkerCycleGate {
  private readonly active = new Set<WorkerName>();
  constructor(
    private readonly connectionString: string,
    private readonly maxConcurrent: number,
    private readonly timeoutMs: number,
  ) {
    if (!Number.isSafeInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 18 ||
        !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
      throw new RangeError('Invalid worker gate configuration');
  }

  get pending(): number { return this.active.size; }

  async run(name: WorkerName, work: () => Promise<unknown>): Promise<WorkerCycleResult> {
    if (!Object.hasOwn(keys, name)) throw new RangeError('Unknown worker');
    if (this.active.has(name)) return { status: 'skipped', reason: 'local_busy' };
    if (this.active.size >= this.maxConcurrent) return { status: 'skipped', reason: 'capacity' };
    this.active.add(name);
    let client: pg.Client | undefined;
    let lost = false, started = false, locked = false;
    let result: WorkerCycleResult = { status: 'unavailable' };
    try {
      client = new pg.Client({
        connectionString: this.connectionString,
        connectionTimeoutMillis: this.timeoutMs,
        query_timeout: this.timeoutMs,
        keepAlive: true,
      });
      client.on('error', () => { lost = true; });
      client.on('end', () => { lost = true; });
      await client.connect();
      const lock = await client.query<{ acquired: boolean }>(
        'select pg_try_advisory_lock($1::int, $2::int) as acquired', [namespace, keys[name]]);
      locked = lock.rows[0]?.acquired === true;
      if (lost) result = { status: 'unavailable' };
      else if (!locked) result = { status: 'skipped', reason: 'remote_busy' };
      else {
        started = true;
        await work();
        result = lost ? { status: 'uncertain' } : { status: 'completed' };
      }
    } catch {
      result = { status: started ? 'uncertain' : 'unavailable' };
    } finally {
      if (client) {
        if (locked && !lost) {
          try {
            const unlocked = await client.query<{ released: boolean }>(
              'select pg_advisory_unlock($1::int, $2::int) as released', [namespace, keys[name]]);
            if (unlocked.rows[0]?.released !== true) lost = true;
          } catch { lost = true; }
        }
        if (started && lost) result = { status: 'uncertain' };
        try { await client.end(); }
        catch { if (started) result = { status: 'uncertain' }; }
      }
      this.active.delete(name);
    }
    return result;
  }
}
