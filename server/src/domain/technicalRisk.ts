// #336: deterministic, side-effect-free evaluation of trusted telemetry.
// Thresholds and sampling cadence must come from an approved monitoring policy.
// No network, notification, retry, purchasing or financial side effects.
export type RiskLevel = 'unknown' | 'normal' | 'pending' | 'warning' | 'critical';
export interface RiskSample { atMs: number; value: number }
export interface RiskPolicy {
  direction: 'high' | 'low';
  warning: number;
  critical: number;
  warningForMs: number;
  criticalForMs: number;
  maxAgeMs: number;
  maxGapMs: number;
}
export interface RiskAssessment {
  level: RiskLevel;
  reason: 'no_samples' | 'invalid_samples' | 'stale' | 'below_threshold' |
    'awaiting_duration' | 'warning_sustained' | 'critical_sustained';
  observed: number | null;
  observedAtMs: number | null;
  sustainedForMs: number | null;
  threshold: number | null;
}
function validMs(x: number) { return Number.isSafeInteger(x) && x >= 0; }
function validatePolicy(p: RiskPolicy) {
  if (!['high', 'low'].includes(p.direction) ||
      !Number.isFinite(p.warning) || !Number.isFinite(p.critical) ||
      !(p.direction === 'high' ? p.warning < p.critical : p.warning > p.critical) ||
      ![p.warningForMs, p.criticalForMs, p.maxAgeMs, p.maxGapMs].every(validMs) ||
      p.maxAgeMs === 0 || p.maxGapMs === 0)
    throw new RangeError('invalid technical risk policy');
}
function unknown(reason: 'no_samples' | 'invalid_samples' | 'stale'): RiskAssessment {
  return { level: 'unknown', reason, observed: null, observedAtMs: null, sustainedForMs: null, threshold: null };
}
/** Samples belong to one metric/component and must arrive in strictly increasing
 * measurement time, not receipt time. Never extrapolate from stale or sparse
 * data: sustained duration is the contiguous observed span, not now minus start.
 * Zero dwell means explicitly configured immediate classification. */
export function assessTechnicalRisk(samples: readonly RiskSample[], policy: RiskPolicy, nowMs: number): RiskAssessment {
  validatePolicy(policy);
  if (!validMs(nowMs)) throw new RangeError('invalid evaluation time');
  if (!samples.length) return unknown('no_samples');
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    if (!validMs(s.atMs) || s.atMs > nowMs || !Number.isFinite(s.value) ||
        (i > 0 && s.atMs <= samples[i - 1]!.atMs)) return unknown('invalid_samples');
  }
  const last = samples[samples.length - 1]!;
  if (nowMs - last.atMs > policy.maxAgeMs) return unknown('stale');
  const breaches = (s: RiskSample, threshold: number) =>
    policy.direction === 'high' ? s.value >= threshold : s.value <= threshold;
  function span(threshold: number): number | null {
    if (!breaches(last, threshold)) return null;
    let start = last.atMs;
    for (let i = samples.length - 2; i >= 0; i--) {
      const s = samples[i]!;
      if (start - s.atMs > policy.maxGapMs || !breaches(s, threshold)) break;
      start = s.atMs;
    }
    return last.atMs - start;
  }
  const observed = { observed: last.value, observedAtMs: last.atMs };
  const critical = span(policy.critical);
  const warning = span(policy.warning);
  if (critical !== null && critical >= policy.criticalForMs)
    return { ...observed, level: 'critical', reason: 'critical_sustained', sustainedForMs: critical, threshold: policy.critical };
  if (warning !== null && warning >= policy.warningForMs)
    return { ...observed, level: 'warning', reason: 'warning_sustained', sustainedForMs: warning, threshold: policy.warning };
  if (critical !== null || warning !== null)
    return { ...observed, level: 'pending', reason: 'awaiting_duration',
      sustainedForMs: critical ?? warning, threshold: critical !== null ? policy.critical : policy.warning };
  return { ...observed, level: 'normal', reason: 'below_threshold', sustainedForMs: null, threshold: policy.warning };
}
