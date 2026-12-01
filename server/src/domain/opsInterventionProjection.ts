// Internal read model only. Canonical sources remain the owners of state and actions.
export const interventionSources = ['incident', 'finance', 'integration', 'document', 'dispute', 'operation'] as const;
export type InterventionSource = typeof interventionSources[number];
export type InterventionState = 'requires_attention' | 'investigating' | 'unknown_outcome' | 'verified_resolved';
export type InterventionPriority = 'critical' | 'high' | 'normal';
export interface InterventionRef {
  scope: string;
  sourceId: string;
  revision: string;
  state: InterventionState;
  priority: InterventionPriority;
  openedAtMs: number;
  dueAtMs: number | null;
  ownerId: string | null;
  // References only; attempt history and evidence remain in the canonical source.
  attemptCount: number;
}
export interface InterventionSnapshot {
  source: InterventionSource;
  scope: string;
  coverage: 'complete' | 'partial' | 'unavailable';
  // A complete snapshot must include all unresolved records in this exact scope.
  rows: readonly InterventionRef[];
}
export interface InterventionItem extends InterventionRef {
  source: InterventionSource;
  overdue: boolean;
  nextStep: 'reconcile_authoritative_status' | 'inspect_canonical_record';
}
const priorities: readonly InterventionPriority[] = ['critical', 'high', 'normal'];
const states: readonly InterventionState[] = ['requires_attention', 'investigating', 'unknown_outcome', 'verified_resolved'];
const token = (x: unknown): x is string =>
  typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(x);
const time = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export function projectInterventionQueue(input: {
  scope: string;
  asOfMs: number;
  snapshots: readonly InterventionSnapshot[];
  limit: number;
}) {
  if (!token(input.scope) || !time(input.asOfMs) ||
      !Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 500 ||
      !Array.isArray(input.snapshots) || input.snapshots.length > interventionSources.length)
    throw new Error('invalid_intervention_scope');
  const coverage = new Map<InterventionSource, InterventionSnapshot['coverage']>();
  const items: InterventionItem[] = [];
  for (const snapshot of input.snapshots) {
    if (!snapshot || snapshot.scope !== input.scope || !interventionSources.includes(snapshot.source) ||
        coverage.has(snapshot.source) || !['complete', 'partial', 'unavailable'].includes(snapshot.coverage) ||
        !Array.isArray(snapshot.rows) || snapshot.rows.length > 10_000 ||
        (snapshot.coverage === 'unavailable' && snapshot.rows.length !== 0))
      throw new Error('invalid_intervention_snapshot');
    coverage.set(snapshot.source, snapshot.coverage);
    const seen = new Set<string>();
    for (const row of snapshot.rows) {
      if (!row || row.scope !== input.scope || !token(row.sourceId) || !token(row.revision) ||
          seen.has(row.sourceId) || !states.includes(row.state) || !priorities.includes(row.priority) ||
          !time(row.openedAtMs) || row.openedAtMs > input.asOfMs ||
          (row.dueAtMs !== null && (!time(row.dueAtMs) || row.dueAtMs < row.openedAtMs)) ||
          (row.ownerId !== null && !token(row.ownerId)) ||
          !Number.isSafeInteger(row.attemptCount) || row.attemptCount < 0)
        throw new Error('invalid_intervention_record');
      seen.add(row.sourceId);
      if (row.state === 'verified_resolved') continue;
      // Do not spread the input: source adapters may have extra private fields.
      items.push({
        scope: row.scope, source: snapshot.source, sourceId: row.sourceId, revision: row.revision,
        state: row.state, priority: row.priority, openedAtMs: row.openedAtMs,
        dueAtMs: row.dueAtMs, ownerId: row.ownerId, attemptCount: row.attemptCount,
        overdue: row.dueAtMs !== null && row.dueAtMs <= input.asOfMs,
        nextStep: row.state === 'unknown_outcome' || snapshot.source === 'finance'
          ? 'reconcile_authoritative_status' : 'inspect_canonical_record',
      });
    }
  }
  items.sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
    Number(b.overdue) - Number(a.overdue) ||
    (a.dueAtMs ?? Infinity) - (b.dueAtMs ?? Infinity) ||
    a.openedAtMs - b.openedAtMs || cmp(a.source, b.source) || cmp(a.sourceId, b.sourceId));
  const sources = interventionSources.map(source => ({
    source, coverage: coverage.get(source) ?? 'unavailable' as const,
  }));
  const complete = sources.every(s => s.coverage === 'complete');
  return {
    asOfMs: input.asOfMs, sources, complete,
    // Observed count, not a global count when any source is incomplete.
    observedCount: items.length,
    truncated: items.length > input.limit,
    emptyConfirmed: complete && items.length === 0,
    items: items.slice(0, input.limit),
  };
}
