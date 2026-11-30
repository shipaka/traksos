// P9-10: pure read model, not an order state machine or an attendance ledger.
export const workPhases = ['road', 'diagnosis', 'repair', 'waiting_parts'] as const;
export type WorkPhase = typeof workPhases[number];
export type WorkEvidence = 'confirmed_event' | 'master_report';
export interface WorkOrderScope {
  orderId: string;
  // Only phases explicitly applicable to this job; e.g. consultation has no road.
  expectedPhases: readonly WorkPhase[];
}
export interface WorkObservation {
  orderId: string;
  phase: WorkPhase;
  startMs: number | null;
  endMs: number | null;
  evidence: WorkEvidence | 'estimate' | 'unknown';
}
type PhaseTotals = {
  eventMs: number;
  reportedMs: number;
  totalMs: number;
  expectedOrders: number;
  ordersWithoutUsableEvidence: number;
};
const validTime = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && Math.abs(n) <= 8_640_000_000_000_000;
const empty = (): PhaseTotals => ({
  eventMs: 0, reportedMs: 0, totalMs: 0,
  expectedOrders: 0, ordersWithoutUsableEvidence: 0,
});
const phaseSet = new Set<string>(workPhases);
type Boundary = { at: number; key: string; phase: WorkPhase; evidence: WorkEvidence; delta: 1 | -1 };
type Active = { phase: WorkPhase; confirmed_event: number; master_report: number };

/**
 * Caller MUST resolve one performer, authorized job scope and evidence provenance.
 * Epoch milliseconds; half-open [from,to). Missing time is never extrapolated.
 * Same order/phase overlaps are unioned. Different orders or phases overlapping
 * are conflict time, excluded from all phase totals (even if both are reports).
 * Event evidence takes precedence over reports only within the same order/phase.
 */
export function summarizeMasterWorkTime(input: {
  fromMs: number;
  toMs: number;
  orders: readonly WorkOrderScope[];
  observations: readonly WorkObservation[];
}) {
  const { fromMs, toMs, orders, observations } = input;
  if (!validTime(fromMs) || !validTime(toMs) || toMs <= fromMs ||
      toMs - fromMs > 366 * 86_400_000) throw new RangeError('invalid reporting period');
  if (orders.length > 10_000 || observations.length > 50_000)
    throw new RangeError('work evidence limit exceeded');
  const scope = new Map<string, Set<WorkPhase>>();
  const phases: Record<WorkPhase, PhaseTotals> = {
    road: empty(), diagnosis: empty(), repair: empty(), waiting_parts: empty(),
  };
  const expected = new Set<string>();
  const keyOf = (orderId: string, phase: WorkPhase) => JSON.stringify([orderId, phase]);
  for (const order of orders) {
    if (!order.orderId || scope.has(order.orderId) ||
        order.expectedPhases.some(p => !phaseSet.has(p)))
      throw new Error('invalid or duplicate order scope');
    const set = new Set(order.expectedPhases);
    scope.set(order.orderId, set);
    for (const p of set) {
      phases[p].expectedOrders++;
      expected.add(keyOf(order.orderId, p));
    }
  }
  let incompleteObservations = 0, excludedEstimates = 0, outsidePeriod = 0;
  const points: Boundary[] = [];
  for (const o of observations) {
    if (!scope.get(o.orderId)?.has(o.phase))
      throw new Error('observation outside applicable order scope');
    if (o.evidence === 'estimate') { excludedEstimates++; continue; }
    if ((o.evidence !== 'confirmed_event' && o.evidence !== 'master_report') ||
        !validTime(o.startMs) || !validTime(o.endMs) || o.endMs <= o.startMs) {
      incompleteObservations++;
      continue;
    }
    const start = Math.max(fromMs, o.startMs), end = Math.min(toMs, o.endMs);
    if (end <= start) { outsidePeriod++; continue; }
    const key = keyOf(o.orderId, o.phase);
    points.push({ at: start, key, phase: o.phase, evidence: o.evidence, delta: 1 },
      { at: end, key, phase: o.phase, evidence: o.evidence, delta: -1 });
  }
  points.sort((a,b) => a.at - b.at);
  const active = new Map<string, Active>();
  const usable = new Set<string>();
  let conflictMs = 0, previous = fromMs;
  for (let i = 0; i < points.length;) {
    const at = points[i].at, span = at - previous;
    if (span > 0) {
      if (active.size > 1) conflictMs += span;
      else if (active.size === 1) {
        const [key, a] = active.entries().next().value!;
        const p = phases[a.phase];
        if (a.confirmed_event > 0) p.eventMs += span;
        else p.reportedMs += span;
        p.totalMs += span;
        usable.add(key);
      }
    }
    while (i < points.length && points[i].at === at) {
      const b = points[i++];
      const a = active.get(b.key) ?? { phase: b.phase, confirmed_event: 0, master_report: 0 };
      a[b.evidence] += b.delta;
      if (a.confirmed_event === 0 && a.master_report === 0) active.delete(b.key);
      else active.set(b.key, a);
    }
    previous = at;
  }
  for (const [id, set] of scope) for (const p of set) {
    if (!usable.has(keyOf(id, p))) phases[p].ordersWithoutUsableEvidence++;
  }
  const observedMs = workPhases.reduce((sum, p) => sum + phases[p].totalMs, 0);
  const waitingMs = phases.waiting_parts.totalMs;
  // Preserve totalMs as active time (road + diagnosis + repair), never waiting.
  const totalMs = observedMs - waitingMs;
  return {
    fromMs, toMs, phases, totalMs, waitingMs, observedMs, conflictMs,
    // Outside observed intervals is not necessarily downtime or missing work.
    unclassifiedPeriodMs: toMs - fromMs - observedMs - conflictMs,
    expectedOrderPhases: expected.size,
    usableOrderPhases: usable.size,
    incompleteObservations, excludedEstimates, outsidePeriod,
  };
}
