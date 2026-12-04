export type DiagnosticWriteResult = 'stored' | 'failed' | 'timeout' | 'saturated';

/**
 * Bounds the caller's wait, not database execution. A timed-out operation still
 * owns its slot until the original promise settles. No retry or in-memory queue.
 */
export class DiagnosticWriteBudget {
  private active = 0;

  constructor(private readonly waitMs: number, private readonly maxInFlight: number) {
    if (!Number.isSafeInteger(waitMs) || waitMs < 1 || waitMs > 30_000 ||
        !Number.isSafeInteger(maxInFlight) || maxInFlight < 1 || maxInFlight > 100) {
      throw new RangeError('Invalid diagnostic write budget');
    }
  }

  async run(write: () => Promise<unknown>): Promise<DiagnosticWriteResult> {
    if (this.active >= this.maxInFlight) return 'saturated';
    this.active++;
    // Convert both synchronous throws and asynchronous rejections into outcomes.
    const work = Promise.resolve().then(write).then(
      (): DiagnosticWriteResult => 'stored',
      (): DiagnosticWriteResult => 'failed',
    ).finally(() => { this.active--; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<DiagnosticWriteResult>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), this.waitMs);
      });
      return await Promise.race([work, deadline]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}
