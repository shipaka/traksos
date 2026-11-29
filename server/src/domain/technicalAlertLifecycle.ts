// #336: deterministic alert lifecycle for a single trusted metric series.
// The caller owns series identity, durable state and outbox delivery.
// A notice is an intent, not proof of successful notification.
import type { RiskAssessment } from './technicalRisk.ts';

export type AlertSeverity = 'warning' | 'critical';
export type AlertNoticeKind = 'opened' | 'escalated' | 'deescalated' | 'reminder' |
  'recovered' | 'telemetry_lost' | 'telemetry_restored';
export interface AlertPolicy {
  recoveryForMs: number;
  recoveryMaxGapMs: number;
  reminderEveryMs: number;
}
export interface AlertState {
  severity: AlertSeverity | null;
  telemetry: 'initial' | 'available' | 'unknown';
  lastEvaluatedAtMs: number | null;
  lastObservedAtMs: number | null;
  normalSinceMs: number | null;
  lastRiskNoticeAtMs: number | null;
  sequence: number;
}
export interface AlertNotice {
  sequence: number;
  kind: AlertNoticeKind;
  severity: AlertSeverity | null;
  atMs: number;
}
export const initialAlertState = (): AlertState => ({
  severity: null, telemetry: 'initial', lastEvaluatedAtMs: null, lastObservedAtMs: null,
  normalSinceMs: null, lastRiskNoticeAtMs: null, sequence: 0
});
const validMs = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function advanceTechnicalAlert(previous: AlertState, assessment: RiskAssessment,
  nowMs: number, policy: AlertPolicy): { state: AlertState; notices: AlertNotice[] } {
  if (!validMs(nowMs) || ![policy.recoveryForMs, policy.recoveryMaxGapMs, policy.reminderEveryMs].every(validMs) ||
      policy.recoveryMaxGapMs === 0 || policy.reminderEveryMs === 0)
    throw new RangeError('invalid alert timing policy');
  if (previous.lastEvaluatedAtMs !== null && nowMs < previous.lastEvaluatedAtMs)
    return { state: { ...previous }, notices: [] };
  const state: AlertState = { ...previous, lastEvaluatedAtMs: nowMs };
  const notices: AlertNotice[] = [];
  const emit = (kind: AlertNoticeKind) => {
    if (!Number.isSafeInteger(state.sequence + 1)) throw new RangeError('alert sequence exhausted');
    notices.push({ sequence: ++state.sequence, kind, severity: state.severity, atMs: nowMs });
    if (kind !== 'telemetry_lost' && kind !== 'telemetry_restored') state.lastRiskNoticeAtMs = nowMs;
  };
  if (assessment.level === 'unknown') {
    state.normalSinceMs = null;
    if (state.telemetry !== 'unknown') {
      state.telemetry = 'unknown';
      emit('telemetry_lost');
    }
    return { state, notices }; // An open alert remains open without evidence of recovery.
  }
  const at = assessment.observedAtMs;
  if (at === null || !validMs(at) || at > nowMs || assessment.observed === null || !Number.isFinite(assessment.observed))
    throw new RangeError('invalid trusted risk assessment');
  // Re-evaluating the same observation never extends recovery or emits a reminder.
  if (state.lastObservedAtMs !== null && at <= state.lastObservedAtMs) return { state, notices };
  const gap = state.lastObservedAtMs === null || at - state.lastObservedAtMs > policy.recoveryMaxGapMs;
  if (gap || state.telemetry !== 'available') state.normalSinceMs = null;
  if (state.telemetry === 'unknown') {
    state.telemetry = 'available';
    emit('telemetry_restored');
  } else state.telemetry = 'available';
  state.lastObservedAtMs = at;
  const level = assessment.level;
  if (level === 'normal') {
    if (state.severity !== null) {
      state.normalSinceMs ??= at;
      if (at - state.normalSinceMs >= policy.recoveryForMs) {
        state.severity = null;
        state.normalSinceMs = null;
        emit('recovered');
      }
    }
    return { state, notices };
  }
  state.normalSinceMs = null;
  if (level === 'pending') return { state, notices };
  if (state.severity === null) {
    state.severity = level;
    emit('opened');
  } else if (state.severity !== level) {
    const kind = level === 'critical' ? 'escalated' : 'deescalated';
    state.severity = level;
    emit(kind);
  } else if (state.lastRiskNoticeAtMs !== null && nowMs - state.lastRiskNoticeAtMs >= policy.reminderEveryMs) {
    emit('reminder');
  }
  return { state, notices };
}
