// P8-19: only expiration metadata, never credentials or raw provider responses.
export type ExpiryReading =
  | { status: 'observed'; atMs: number; expiresAtMs: number }
  | { status: 'expired_certificate'; atMs: number }
  | { status: 'unavailable'; atMs: number };
export interface ExpiryPolicy {
  warningWithinMs: number;
  criticalWithinMs: number;
  maxAgeMs: number;
}
export interface ExpiryAssessment {
  level: 'unknown' | 'normal' | 'warning' | 'critical' | 'expired';
  reason: 'missing' | 'invalid' | 'stale' | 'unavailable' | 'valid' | 'approaching' | 'imminent' | 'expired';
  observedAtMs: number | null;
  expiresAtMs: number | null;
  remainingMs: number | null;
}
const ms = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
function unknown(reason: ExpiryAssessment['reason']): ExpiryAssessment {
  return {level:'unknown',reason,observedAtMs:null,expiresAtMs:null,remainingMs:null};
}
export function assessCredentialExpiry(reading: ExpiryReading | null, policy: ExpiryPolicy, nowMs: number): ExpiryAssessment {
  if (!ms(nowMs) || !ms(policy.warningWithinMs) || !ms(policy.criticalWithinMs) ||
      !ms(policy.maxAgeMs) || policy.maxAgeMs === 0 || policy.criticalWithinMs >= policy.warningWithinMs)
    throw new RangeError('invalid expiry policy');
  if (!reading) return unknown('missing');
  if (!ms(reading.atMs) || reading.atMs > nowMs) return unknown('invalid');
  if (nowMs-reading.atMs > policy.maxAgeMs) return unknown('stale');
  if (reading.status === 'unavailable') return unknown('unavailable');
  if (reading.status === 'expired_certificate')
    return {level:'expired',reason:'expired',observedAtMs:reading.atMs,expiresAtMs:null,remainingMs:null};
  if (reading.status !== 'observed' || !ms(reading.expiresAtMs)) return unknown('invalid');
  const remainingMs=reading.expiresAtMs-nowMs;
  const level=remainingMs<=0?'expired':remainingMs<=policy.criticalWithinMs?'critical':
    remainingMs<=policy.warningWithinMs?'warning':'normal';
  const reason=level==='expired'?'expired':level==='critical'?'imminent':level==='warning'?'approaching':'valid';
  return {level,reason,observedAtMs:reading.atMs,expiresAtMs:reading.expiresAtMs,remainingMs};
}
