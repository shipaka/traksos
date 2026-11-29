import type { ShutdownWork } from './shutdownWork.ts';

type Reason = 'ready' | 'draining' | 'unknown_revision' | 'probe_busy' | 'db_timeout' | 'db_unavailable';
export type Readiness = { ready: boolean; reason: Reason; buildRevision: string | null; sandbox: boolean };

/**
 * A candidate must answer with its exact revision and fresh DB evidence.
 * This is a necessary release check, not proof that business smoke tests,
 * worker handoff, rollback or cross-version compatibility succeeded.
 */
export class ReleaseReadiness {
  private probing = false;
  private readonly revision: string | null;
  constructor(
    private readonly work: ShutdownWork,
    revision: string,
    private readonly sandbox: boolean,
    private readonly probe: () => Promise<boolean>,
    private readonly timeoutMs: number,
  ) {
    this.revision = /^[0-9a-f]{40}$/.test(revision) ? revision : null;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
      throw new RangeError('Invalid readiness timeout');
  }

  private result(reason: Reason): Readiness {
    return { ready: reason === 'ready', reason, buildRevision: this.revision, sandbox: this.sandbox };
  }

  async check(): Promise<Readiness> {
    if (!this.work.isAccepting) return this.result('draining');
    if (!this.revision) return this.result('unknown_revision');
    if (this.probing) return this.result('probe_busy');
    const task = this.work.run(this.probe);
    if (!task) return this.result('draining');
    this.probing = true;
    // A reporting timeout cannot cancel DB I/O. Hold the slot until the
    // underlying operation settles, and keep it registered for shutdown.
    const release = () => { this.probing = false; };
    void task.then(release, release);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const reason = await Promise.race<Reason>([
        task.then(ok => ok === true ? 'ready' : 'db_unavailable', () => 'db_unavailable'),
        new Promise<Reason>(resolve => { timer = setTimeout(() => resolve('db_timeout'), this.timeoutMs); }),
      ]);
      return this.result(this.work.isAccepting ? reason : 'draining');
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}
