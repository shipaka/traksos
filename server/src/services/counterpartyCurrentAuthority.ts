import { createHash, randomBytes, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import type { CounterpartyEvidenceRevision } from './counterpartyEvidenceRevision.ts';

export interface CounterpartyCurrentCandidate extends CounterpartyEvidenceRevision {
  keyId: string;
  keyFingerprint: string;
}
export type CounterpartyCurrentCheck = (candidate: Readonly<CounterpartyCurrentCandidate>, signal: AbortSignal) => Promise<boolean>;
export const MAX_COUNTERPARTY_AUTHORITY_BYTES = 16 * 1024;
const MAX_WINDOW_MS = 30_000; // candidate policy, subject to approval
const opaque = z.string().min(1).max(160).refine(s => s.trim() === s && !/[\x00-\x1f\x7f]/.test(s));
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const instant = z.string().refine(s => {
  const n = Date.parse(s);
  return Number.isFinite(n) && new Date(n).toISOString() === s;
});
const candidateSchema = z.object({
  sourceId: opaque, scopeId: opaque, counterpartyId: opaque,
  buyerInn: z.string().regex(/^(?:\d{10}|\d{12})$/),
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  generatedAt: instant, digest: hash, keyId: opaque, keyFingerprint: hash,
}).strict();
const assertionSchema = z.object({
  format: z.literal('traksos-counterparty-current-v1'),
  authorityId: opaque, nonce: hash, issuedAt: instant, expiresAt: instant,
  candidate: candidateSchema, status: z.enum(['current','superseded','revoked','unavailable']),
}).strict();
export type CounterpartyAuthorityChallenge = Readonly<{
  nonce: string; candidate: Readonly<CounterpartyCurrentCandidate>;
}>;
export interface CounterpartyCurrentAuthorityConfig {
  authorityId: string;
  publicKey: KeyObject;
  maxAgeMs: number;
  now: () => Date;
  // Must independently read authoritative latest revision AND key status.
  // Never echo the proposed candidate as current without verification.
  readAssertion: (challenge: CounterpartyAuthorityChallenge, signal: AbortSignal) =>
    Promise<{ payload: Uint8Array; signature: Uint8Array } | null>;
}
export function counterpartyKeyFingerprint(key: KeyObject): string {
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') throw Error('Invalid Ed25519 public key');
  return createHash('sha256').update(key.export({ type:'spki', format:'der' })).digest('hex');
}
function same(a: CounterpartyCurrentCandidate,b: CounterpartyCurrentCandidate): boolean {
  return a.sourceId===b.sourceId && a.scopeId===b.scopeId && a.counterpartyId===b.counterpartyId &&
    a.buyerInn===b.buyerInn && a.revision===b.revision && a.generatedAt===b.generatedAt &&
    a.digest===b.digest && a.keyId===b.keyId && a.keyFingerprint===b.keyFingerprint;
}
/** Candidate protocol: a fresh challenge per invocation; distinct pinned
 * authority key; no trust-on-first-use, no cached positive authorization.
 * A valid response establishes only the issuer's current assertion at that instant.
 */
export function createCounterpartyCurrentAuthority(config: CounterpartyCurrentAuthorityConfig): CounterpartyCurrentCheck {
  const {authorityId, publicKey, maxAgeMs, now, readAssertion} = config;
  const authorityFingerprint = counterpartyKeyFingerprint(publicKey);
  if (!opaque.safeParse(authorityId).success || !Number.isSafeInteger(maxAgeMs) ||
      maxAgeMs < 1 || maxAgeMs > MAX_WINDOW_MS || typeof now !== 'function' ||
      typeof readAssertion !== 'function') throw Error('Invalid counterparty current authority config');
  return async (input, signal) => {
    try {
      const parsed = candidateSchema.safeParse(input);
      if (!parsed.success || signal.aborted || parsed.data.keyFingerprint===authorityFingerprint) return false;
      const candidate = Object.freeze(parsed.data);
      const started = now().getTime();
      if (!Number.isFinite(started) || Date.parse(candidate.generatedAt)>started) return false;
      const nonce = randomBytes(32).toString('hex');
      const challenge = Object.freeze({ nonce, candidate });
      const result = await readAssertion(challenge, signal);
      if (signal.aborted || !result || !(result.payload instanceof Uint8Array) ||
          !(result.signature instanceof Uint8Array) || result.payload.byteLength===0 ||
          result.payload.byteLength>MAX_COUNTERPARTY_AUTHORITY_BYTES || result.signature.byteLength!==64) return false;
      const payload = Buffer.from(result.payload);
      if (!verify(null,payload,publicKey,Buffer.from(result.signature))) return false;
      const parsedAssertion=assertionSchema.safeParse(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(payload)));
      if (!parsedAssertion.success || signal.aborted) return false;
      const a=parsedAssertion.data;
      const finished=now().getTime(), issued=Date.parse(a.issuedAt), expires=Date.parse(a.expiresAt);
      return a.authorityId===authorityId && a.nonce===nonce && a.status==='current' &&
        same(a.candidate,candidate) && Number.isFinite(finished) && started<=issued &&
        issued<=finished && finished<expires && expires-issued<=maxAgeMs &&
        finished-started<=maxAgeMs;
    } catch { return false; }
  };
}
