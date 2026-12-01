import { createHash, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { COUNTERPARTY_REVIEW_MAX_OBSERVATIONS } from '../domain/counterpartyEvidence.ts';
import { counterpartySourceObservationSchema, type CounterpartyLocalSource } from './counterpartySourceCollection.ts';
import { counterpartyKeyFingerprint, type CounterpartyCurrentCheck } from './counterpartyCurrentAuthority.ts';
import type { CounterpartyRevisionFence } from './counterpartyEvidenceRevision.ts';

type Lookup = Parameters<CounterpartyLocalSource['read']>[0];
const opaque = z.string().min(1).max(160).refine(s => s.trim() === s && !/[\x00-\x1f\x7f]/.test(s));
const timestamp = z.string().refine(s => {
  const ms = Date.parse(s);
  return Number.isFinite(ms) && new Date(ms).toISOString() === s;
});
const lookupSchema = z.object({
  scopeId: opaque, counterpartyId: opaque, buyerInn: z.string().regex(/^(?:\d{10}|\d{12})$/),
}).strict();
// Validate the full shared observation schema before advancing durable state.
const rowSchema = counterpartySourceObservationSchema.extend({ observedAt: timestamp });
const envelope = z.object({
  format: z.literal('traksos-counterparty-evidence-v2'),
  sourceId: opaque, keyId: opaque, generatedAt: timestamp,
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  lookup: lookupSchema, coverage: z.enum(['complete', 'partial', 'unavailable']),
  observations: z.array(rowSchema).max(COUNTERPARTY_REVIEW_MAX_OBSERVATIONS),
}).strict();

export const MAX_COUNTERPARTY_SIGNED_BYTES = 256 * 1024;
export interface SignedCounterpartyPackage {
  payload: Uint8Array;
  signature: Uint8Array;
}
export interface SignedCounterpartyConfig {
  sourceId: string;
  scopeId: string;
  keyId: string;
  publicKey: KeyObject;
  maxPackageAgeMs: number;
  now: () => Date;
  revisionFence: CounterpartyRevisionFence;
  currentAuthority: CounterpartyCurrentCheck;
  // Trusted server-side retrieval only, with transport limits and abort support.
  readPackage: (lookup: Readonly<Lookup>, signal: AbortSignal) => Promise<SignedCounterpartyPackage | null>;
}

/** Internal adapter for authenticated stored packages. The signature proves
 * possession of a pinned exporter key, NOT the authority or truth of records.
 * An independently authorized source and field policy are still needed.
 */
export function createSignedCounterpartySource(config: SignedCounterpartyConfig): CounterpartyLocalSource {
  const { sourceId, scopeId, keyId, publicKey, maxPackageAgeMs, now, readPackage, revisionFence, currentAuthority } = config;
  if (![sourceId, scopeId, keyId].every(v => opaque.safeParse(v).success) ||
      publicKey.type !== 'public' || publicKey.asymmetricKeyType !== 'ed25519' ||
      !Number.isSafeInteger(maxPackageAgeMs) || maxPackageAgeMs <= 0 ||
      typeof now !== 'function' || typeof readPackage !== 'function' || typeof revisionFence !== 'function' || typeof currentAuthority !== 'function') {
    throw new Error('Invalid counterparty signed source configuration');
  }
  const keyFingerprint = counterpartyKeyFingerprint(publicKey);
  return {
    sourceId,
    async read(lookup, signal) {
      const unavailable = () => ({ lookup: { ...lookup }, coverage: 'unavailable', observations: [] });
      if (signal.aborted || !lookupSchema.safeParse(lookup).success || lookup.scopeId !== scopeId) return unavailable();
      const requested = Object.freeze({ ...lookup });
      try {
        const pkg = await readPackage(requested, signal);
        if (signal.aborted || !pkg || !(pkg.payload instanceof Uint8Array) ||
            !(pkg.signature instanceof Uint8Array) || pkg.payload.byteLength === 0 ||
            pkg.payload.byteLength > MAX_COUNTERPARTY_SIGNED_BYTES || pkg.signature.byteLength !== 64) return unavailable();
        const payload = Buffer.from(pkg.payload);
        const signature = Buffer.from(pkg.signature);
        if (!verify(null, payload, publicKey, signature)) return unavailable();
        const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(payload);
        const parsed = envelope.safeParse(JSON.parse(raw));
        if (!parsed.success || signal.aborted) return unavailable();
        const e = parsed.data;
        const current = now().getTime();
        const generated = Date.parse(e.generatedAt);
        if (!Number.isFinite(current) || generated > current || current - generated > maxPackageAgeMs ||
            e.sourceId !== sourceId || e.keyId !== keyId ||
            e.lookup.scopeId !== requested.scopeId || e.lookup.counterpartyId !== requested.counterpartyId ||
            e.lookup.buyerInn !== requested.buyerInn || (e.coverage === 'unavailable' && e.observations.length !== 0) ||
            e.observations.some(r => Date.parse(r.observedAt) > generated) ||
            new Set(e.observations.map(r => r.evidenceId)).size !== e.observations.length) return unavailable();
        const revision = Object.freeze({ sourceId, ...requested, revision: e.revision,
          generatedAt: e.generatedAt, digest: createHash('sha256').update(payload).digest('hex') });
        const candidate = Object.freeze({ ...revision, keyId, keyFingerprint });
        // A valid historical signature is not proof of current source authority.
        if (await currentAuthority(candidate, signal) !== true || signal.aborted) return unavailable();
        const accepted = await revisionFence(revision, signal);
        if (accepted !== true || signal.aborted) return unavailable();
        // Fresh independent challenge after durable acknowledgement.
        if (await currentAuthority(candidate, signal) !== true || signal.aborted) return unavailable();
        const finished = now().getTime();
        if (accepted !== true || signal.aborted || !Number.isFinite(finished) || generated > finished ||
            finished - generated > maxPackageAgeMs || e.coverage === 'unavailable') return unavailable();
        // Downstream collector still projects the source's field permissions.
        return { lookup: e.lookup, coverage: e.coverage, observations: e.observations };
      } catch {
        return unavailable();
      }
    },
  };
}
