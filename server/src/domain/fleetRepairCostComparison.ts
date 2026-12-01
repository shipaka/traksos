// P12-08: read-only projection of reconciled, server-scoped evidence.
// Do not use this contract for request-supplied financial facts.
export type Coverage = 'complete' | 'partial' | 'unavailable';
export type CostKind = 'labor' | 'materials' | 'downtime' | 'other';
export type RepairMode = 'internal' | 'external';
export type Allocation = { canonicalLineId: string; kopecks: string };
export type Cost = { coverage: Coverage; allocations: readonly Allocation[] };
export type RepairEvidence = {
  organizationId: string; vehicleId: string; repairId: string; mode: RepairMode;
  workScopeId: string; vehicleClassId: string; finishedAtMs: number;
  confirmationAtMs: number; costs: Readonly<Record<CostKind, Cost>>;
};
export type ComparisonInput = {
  organizationId: string; workScopeId: string; vehicleClassId: string;
  period: { fromMs: number; toMs: number }; asOfMs: number;
  minimumSample: number; coverage: Readonly<Record<RepairMode, Coverage>>;
  repairs: readonly RepairEvidence[];
};
const kinds = ['labor', 'materials', 'downtime', 'other'] as const;
const modes = ['internal', 'external'] as const;
const validCoverage = (x: unknown): x is Coverage =>
  x === 'complete' || x === 'partial' || x === 'unavailable';
const id = (x: unknown): x is string =>
  typeof x === 'string' && x.length > 0 && x.length <= 160 && x.trim() === x;
const uint = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const fail = (): never => { throw Error('invalid_repair_cost_comparison_evidence'); };
const empty = () => ({ observed: 0n, lines: 0, complete: 0, partial: 0, unavailable: 0 });
const bucket = () => ({
  count: 0, fullyCosted: 0, fullTotal: 0n,
  costs: { labor: empty(), materials: empty(), downtime: empty(), other: empty() }
});
export function compareFleetRepairCosts(i: ComparisonInput) {
  if (!id(i.organizationId) || !id(i.workScopeId) || !id(i.vehicleClassId) ||
      !uint(i.period.fromMs) || !uint(i.period.toMs) || !uint(i.asOfMs) ||
      i.period.fromMs >= i.period.toMs || i.period.toMs > i.asOfMs ||
      !uint(i.minimumSample) || i.minimumSample < 1 || i.minimumSample > 5000 ||
      !modes.every(m => validCoverage(i.coverage[m])) ||
      !Array.isArray(i.repairs) || i.repairs.length > 5000) fail();
  const buckets = { internal: bucket(), external: bucket() };
  const repairs = new Set<string>(), lines = new Set<string>();
  for (const r of i.repairs) {
    // The adapter must supply a prefiltered, ACL-checked exact cohort.
    // Reject scope contamination instead of silently reporting on it.
    if (r.organizationId !== i.organizationId || r.workScopeId !== i.workScopeId ||
        r.vehicleClassId !== i.vehicleClassId || !id(r.vehicleId) || !id(r.repairId) ||
        (r.mode !== 'internal' && r.mode !== 'external') ||
        !uint(r.finishedAtMs) || r.finishedAtMs < i.period.fromMs || r.finishedAtMs >= i.period.toMs ||
        !uint(r.confirmationAtMs) || r.confirmationAtMs < r.finishedAtMs ||
        r.confirmationAtMs > i.asOfMs || i.coverage[r.mode] === 'unavailable') fail();
    const key = JSON.stringify([r.mode, r.repairId]);
    if (repairs.has(key)) fail();
    repairs.add(key);
    const b = buckets[r.mode]; b.count++;
    let total = 0n, complete = true;
    for (const kind of kinds) {
      const c = r.costs[kind];
      if (!c || !validCoverage(c.coverage) || !Array.isArray(c.allocations) ||
          c.allocations.length > 200 ||
          (c.coverage === 'unavailable' && c.allocations.length !== 0)) fail();
      const a = b.costs[kind]; a[c.coverage]++;
      if (c.coverage !== 'complete') complete = false;
      for (const line of c.allocations) {
        if (!id(line.canonicalLineId) || lines.has(line.canonicalLineId) ||
            typeof line.kopecks !== 'string' || !/^(?:0|[1-9][0-9]{0,29})$/.test(line.kopecks)) fail();
        lines.add(line.canonicalLineId);
        if (lines.size > 100000) fail();
        const value = BigInt(line.kopecks);
        a.observed += value; a.lines++; total += value;
      }
    }
    if (complete) { b.fullyCosted++; b.fullTotal += total; }
  }
  const summaries = modes.map(mode => {
    const b = buckets[mode];
    const full = i.coverage[mode] === 'complete' && b.count > 0 && b.count === b.fullyCosted;
    const components = kinds.map(kind => {
      const c = b.costs[kind];
      const known = c.lines > 0 || c.complete > 0;
      const all = i.coverage[mode] === 'complete' && b.count > 0 && c.complete === b.count;
      return { kind, observedKopecks: known ? c.observed.toString() : null,
        completeCount: c.complete, partialCount: c.partial, unavailableCount: c.unavailable,
        totalKopecks: all ? c.observed.toString() : null };
    });
    return { mode, cohortCoverage: i.coverage[mode], completedRepairs: b.count,
      fullyCostedRepairs: b.fullyCosted, components,
      totalKopecks: full ? b.fullTotal.toString() : null,
      averageKopecks: full ? { numerator: b.fullTotal.toString(), denominator: b.count } : null };
  });
  const a = buckets.internal, b = buckets.external;
  const comparable = summaries.every(s => s.totalKopecks !== null && s.completedRepairs >= i.minimumSample);
  // Exact difference of means: external minus internal. No floating point,
  // no arbitrary rounding and no conclusion when either cohort is incomplete.
  const difference = comparable ? {
    numerator: (b.fullTotal * BigInt(a.count) - a.fullTotal * BigInt(b.count)).toString(),
    denominator: (BigInt(a.count) * BigInt(b.count)).toString()
  } : null;
  return { organizationId: i.organizationId, workScopeId: i.workScopeId,
    vehicleClassId: i.vehicleClassId, period: { ...i.period }, asOfMs: i.asOfMs,
    currency: 'RUB' as const, minimumSample: i.minimumSample, summaries, difference,
    comparisonStatus: comparable ? 'comparable' as const :
      summaries.some(s => s.cohortCoverage !== 'complete' ||
        s.completedRepairs !== s.fullyCostedRepairs) ? 'incomplete_evidence' as const : 'insufficient_sample' as const,
    differenceBasis: 'external_minus_internal_mean' as const,
    causalSavingsAssessed: false as const, commissionsChanged: false as const };
}
