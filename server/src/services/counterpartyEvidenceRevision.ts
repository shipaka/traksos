import { createHash } from 'node:crypto';
import type { Db } from '../db/index.ts';

export interface CounterpartyEvidenceRevision {
  sourceId: string;
  scopeId: string;
  counterpartyId: string;
  buyerInn: string;
  revision: number;
  generatedAt: string;
  digest: string;
}
export type CounterpartyRevisionFence = (value: Readonly<CounterpartyEvidenceRevision>, signal: AbortSignal) => Promise<boolean>;
const opaque = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 160 &&
  s.trim() === s && !/[\x00-\x1f\x7f]/.test(s);
const validTime = (s: unknown): s is string => {
  if (typeof s !== 'string') return false;
  const n = Date.parse(s);
  return Number.isFinite(n) && new Date(n).toISOString() === s;
};
function valid(v: Readonly<CounterpartyEvidenceRevision>): boolean {
  return [v.sourceId, v.scopeId, v.counterpartyId].every(opaque) &&
    typeof v.buyerInn === 'string' && /^(?:\d{10}|\d{12})$/.test(v.buyerInn) &&
    Number.isSafeInteger(v.revision) && v.revision > 0 && validTime(v.generatedAt) &&
    typeof v.digest === 'string' && /^[a-f0-9]{64}$/.test(v.digest);
}
/** Only call after signature and schema checks. Do not expose a public route.
 * This is a high-water mark, not a proof of the source's latest revision.
 * A key change does not change stream identity; retention/restore are critical.
 */
export function createPgCounterpartyRevisionFence(db: Db): CounterpartyRevisionFence {
  return async (value, signal) => {
    if (db.driver !== 'pg' || signal.aborted || !valid(value)) return false;
    const v = { ...value };
    const stream = createHash('sha256').update(JSON.stringify([
      'traksos-counterparty-revision-stream-v1', v.sourceId, v.scopeId, v.counterpartyId, v.buyerInn,
    ])).digest('hex');
    try {
      const row = await db.tx(async q => {
        if (signal.aborted) return null;
        return q.one<{ revision: string; digest: string }>(`
          insert into counterparty_evidence_revision_fence as f
            (stream_sha256, revision, generated_at, payload_sha256)
          values ($1,$2::bigint,$3::timestamptz,$4)
          on conflict (stream_sha256) do update set
            revision=excluded.revision, generated_at=excluded.generated_at, payload_sha256=excluded.payload_sha256
          where (f.revision < excluded.revision and f.generated_at <= excluded.generated_at)
            or (f.revision = excluded.revision and f.generated_at = excluded.generated_at
                and f.payload_sha256 = excluded.payload_sha256)
          returning revision::text as revision, payload_sha256 as digest
        `, [stream, String(v.revision), v.generatedAt, v.digest]);
      });
      return !signal.aborted && row !== null && row.revision === String(v.revision) && row.digest === v.digest;
    } catch { return false; }
  };
}
