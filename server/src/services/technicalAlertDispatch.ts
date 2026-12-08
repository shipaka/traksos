// #336: one bounded dispatch cycle; an explicit transport may run in a
// separate worker process. Still requires PostgreSQL; not an external watchdog.
import type { TechnicalAlertDelivery, DeliveryOutcome } from './technicalAlertDelivery.ts';

type Claim = NonNullable<Awaited<ReturnType<TechnicalAlertDelivery['claim']>>>;
type Queue = Pick<TechnicalAlertDelivery, 'enqueue' | 'claim' | 'finish' | 'expire'>;
export type TechnicalNoticeEnvelope = Pick<Claim, 'seriesId' | 'sequence' | 'metric' | 'kind' | 'severity' | 'atMs'> &
  { idempotencyKey: string };
export type TechnicalTransport = (notice: TechnicalNoticeEnvelope) => Promise<DeliveryOutcome>;
export interface DispatchOptions {
  channelId: string;
  notBeforeMs: number;
  batchLimit: number;
  leaseMs: number;
  sendTimeoutMs: number;
}
export interface DispatchResult {
  state: 'busy' | 'complete' | 'budget_reached' | 'transport_timeout' | 'ack_unknown' | 'queue_unavailable';
  accepted: number;
  rejected: number;
  unknown: number;
}

export class TechnicalAlertDispatch {
  private active = false;
  private sending = false;
  private readonly options: DispatchOptions;
  constructor(private readonly queue: Queue, private readonly transport: TechnicalTransport, options: DispatchOptions) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.channelId) ||
      !Number.isSafeInteger(options.notBeforeMs) || options.notBeforeMs < 0 ||
      !Number.isSafeInteger(options.batchLimit) || options.batchLimit < 1 || options.batchLimit > 1000 ||
      !Number.isSafeInteger(options.leaseMs) || options.leaseMs > 3600000 ||
      !Number.isSafeInteger(options.sendTimeoutMs) || options.sendTimeoutMs < 1 || options.sendTimeoutMs >= options.leaseMs)
      throw new RangeError('invalid technical dispatch policy');
    this.options = { ...options };
  }
  get inFlight() { return this.active || this.sending; }

  private async send(claim: Claim): Promise<{ outcome: DeliveryOutcome; timedOut: boolean }> {
    const notice: TechnicalNoticeEnvelope = {
      seriesId: claim.seriesId, sequence: claim.sequence, metric: claim.metric,
      kind: claim.kind, severity: claim.severity, atMs: claim.atMs,
      idempotencyKey: [claim.channelId, claim.seriesId, claim.sequence].join(':')
    };
    this.sending = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const actual = Promise.resolve().then(() => this.transport(notice)).then(
      (outcome): { outcome: DeliveryOutcome; timedOut: boolean } => ({
        outcome: outcome === 'accepted' || outcome === 'rejected' ? outcome : 'unknown', timedOut: false
      }), () => ({ outcome: 'unknown' as const, timedOut: false })
    ).finally(() => { this.sending = false; });
    try {
      return await Promise.race([actual, new Promise<{ outcome: DeliveryOutcome; timedOut: boolean }>(resolve => {
        timer = setTimeout(() => resolve({outcome:'unknown', timedOut:true}), this.options.sendTimeoutMs);
      })]);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }

  async runOnce(): Promise<DispatchResult> {
    const result: DispatchResult = { state: 'busy', accepted: 0, rejected: 0, unknown: 0 };
    if (this.inFlight) return result;
    this.active = true;
    const o = this.options;
    try {
      await this.queue.expire(o.batchLimit);
      await this.queue.enqueue(o.channelId, o.notBeforeMs, o.batchLimit);
      for (let i = 0; i < o.batchLimit; i++) {
        const claim = await this.queue.claim(o.channelId, o.leaseMs, o.notBeforeMs);
        if (!claim) return {...result,state:'complete'};
        const sent = await this.send(claim);
        // Never retry a send or its ambiguous acknowledgement automatically.
        let acknowledged = false;
        try { acknowledged = await this.queue.finish(claim.attemptToken, sent.outcome); } catch { /* lease expiry reconciles to unknown */ }
        if (!acknowledged) return {...result,state:'ack_unknown',unknown:result.unknown+1};
        result[sent.outcome]++;
        if (sent.timedOut) return {...result,state:'transport_timeout'};
      }
      return {...result,state:'budget_reached'};
    } catch {
      return {...result,state:'queue_unavailable'};
    } finally { this.active = false; }
  }
}
