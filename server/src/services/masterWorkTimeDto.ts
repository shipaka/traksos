import type { readMasterWorkTime } from './masterWorkTimeRead.ts';
import { workPhases } from './masterWorkTime.ts';

type Source = Awaited<ReturnType<typeof readMasterWorkTime>>;
type State = 'observed_partial' | 'no_usable_evidence' | 'unavailable';

/** Presentation contract, not a payroll ledger. Never turn unknown into zero. */
export function masterWorkTimeDto(source: Source) {
  const { totals, availability } = source;
  const periodMs = totals.toMs - totals.fromMs;
  const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const requireValid = (ok: boolean) => {
    if (!ok) throw new Error('inconsistent work-time summary');
  };
  requireValid(natural(periodMs) && periodMs > 0);
  const phases = workPhases.map(phase => {
    const p = totals.phases[phase];
    requireValid([p.eventMs,p.reportedMs,p.totalMs,p.expectedOrders,
      p.ordersWithoutUsableEvidence].every(natural) &&
      p.totalMs === p.eventMs + p.reportedMs &&
      p.ordersWithoutUsableEvidence <= p.expectedOrders);
    const enabled = availability[phase] !== 'unavailable';
    requireValid(enabled || (p.totalMs === 0 && p.expectedOrders === 0));
    const state: State = !enabled ? 'unavailable' :
      p.totalMs > 0 ? 'observed_partial' : 'no_usable_evidence';
    return {
      phase,state,
      durationMs: state === 'observed_partial' ? p.totalMs : null,
      eventMs: state === 'observed_partial' ? p.eventMs : null,
      reportedMs: state === 'observed_partial' ? p.reportedMs : null,
      expectedOrders: enabled ? p.expectedOrders : null,
      ordersWithUsableEvidence: enabled ? p.expectedOrders-p.ordersWithoutUsableEvidence : null,
      ordersWithoutUsableEvidence: enabled ? p.ordersWithoutUsableEvidence : null,
      denominator: phase === 'road' ? 'scoped_road_orders' as const :
        'orders_with_voluntary_observations' as const,
    };
  });
  const sum = phases.reduce((n,p)=>n+(p.durationMs??0),0);
  const waiting = phases.find(p=>p.phase==='waiting_parts')!;
  requireValid([totals.totalMs,totals.waitingMs,totals.observedMs,totals.conflictMs,
    totals.unclassifiedPeriodMs,totals.incompleteObservations,totals.excludedEstimates].every(natural) &&
    sum === totals.observedMs && totals.waitingMs === (waiting.durationMs??0) &&
    totals.totalMs + totals.waitingMs === totals.observedMs &&
    totals.observedMs + totals.conflictMs + totals.unclassifiedPeriodMs === periodMs);
  return {
    version: 1 as const,
    fromDate:source.fromDate, untilDate:source.untilDate,timeZone:source.timeZone,
    scope:source.scope, historyCoverage:source.historyCoverage,
    coverage:'partial' as const,
    phases,
    activeObservedMs:totals.totalMs > 0 ? totals.totalMs : null,
    waitingObservedMs:waiting.durationMs,
    allObservedMs:totals.observedMs > 0 ? totals.observedMs : null,
    conflictMs:totals.conflictMs,
    unclassifiedPeriodMs:totals.unclassifiedPeriodMs,
    onsiteCoverage:source.onsiteCoverage,
    incompleteObservations:totals.incompleteObservations,
    excludedEstimates:totals.excludedEstimates,
    use:'personal_analytics_only' as const,
  };
}
