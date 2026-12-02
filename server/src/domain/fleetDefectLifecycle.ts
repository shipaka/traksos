// Shared defect lifecycle for P4-02/03, P5-05, P9-04, P12-05.
// This is a projection of the canonical technical registry, not a second store.
// Authorization, source ownership, evidence verification and event persistence
// are the caller's responsibility. No event implies roadworthiness.
export type DefectPriority = 'unclassified' | 'routine' | 'urgent' | 'critical';
export type DefectStatus = 'open' | 'deferred' | 'in_repair' | 'awaiting_confirmation' | 'resolved';
type Base = { id: string; actorId: string; atMs: number };
export type DefectEvent = Base & (
  | { kind: 'reported'; description: string; inspectionRef?: string }
  | { kind: 'triaged'; priority: Exclude<DefectPriority, 'unclassified'>; reason: string }
  | { kind: 'assigned'; responsibleId: string; dueMs: number | null }
  | { kind: 'deferred'; dueMs: number; reason: string }
  | { kind: 'repair_started'; repairRef: string }
  | { kind: 'repair_reported'; evidenceRef: string }
  | { kind: 'confirmed'; evidenceRef: string; reason: string }
  | { kind: 'reopened'; reason: string }
);
export type DefectKey = { ownerId: string; vehicleId: string; defectId: string };
export class DefectHistoryError extends Error {
  constructor(public readonly code: string) { super(code); }
}
const fail = (code: string): never => { throw new DefectHistoryError(code); };
const present = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const time = (v: number) => Number.isSafeInteger(v) && v >= 0;

/** Project strictly ordered, already authorized events. Never silently repair
 * invalid transitions or infer resolution from a closed external order.
 * asOfMs is supplied by the server, not a client's device clock.
 */
export function projectFleetDefect(key: DefectKey, events: readonly DefectEvent[], asOfMs: number) {
  if (!present(key.ownerId) || !present(key.vehicleId) || !present(key.defectId) || !time(asOfMs))
    fail('invalid_scope');
  if (events.length === 0 || events[0].kind !== 'reported') fail('missing_report');
  const seen = new Set<string>();
  let status: DefectStatus = 'open';
  let priority: DefectPriority = 'unclassified';
  let responsibleId: string | null = null, dueMs: number | null = null;
  let description = '', inspectionRef: string | null = null;
  let repairRef: string | null = null, repairEvidenceRef: string | null = null;
  let confirmationRef: string | null = null, resolvedAtMs: number | null = null;
  let deferredReason: string | null = null;
  let previous = -1;
  for (const [index, e] of events.entries()) {
    if (!present(e.id) || !present(e.actorId) || !time(e.atMs) || e.atMs < previous || e.atMs > asOfMs)
      fail('invalid_event');
    if (seen.has(e.id)) fail('duplicate_event');
    seen.add(e.id);
    previous = e.atMs;
    if (status === 'resolved' && e.kind !== 'reopened') fail('resolved_defect');
    switch (e.kind) {
      case 'reported':
        if (index !== 0 || !present(e.description) || (e.inspectionRef !== undefined && !present(e.inspectionRef)))
          fail('invalid_report');
        description = e.description.trim(); inspectionRef = e.inspectionRef ?? null;
        break;
      case 'triaged':
        if (!['routine', 'urgent', 'critical'].includes(e.priority) || !present(e.reason)) fail('invalid_triage');
        priority = e.priority;
        // A newly critical defect cannot remain in the deferred queue.
        if (status === 'deferred' && priority === 'critical') { status = 'open'; deferredReason = null; }
        break;
      case 'assigned':
        if (!present(e.responsibleId) || (e.dueMs !== null && (!time(e.dueMs) || e.dueMs < e.atMs)))
          fail('invalid_assignment');
        // A deferred defect must retain a real deadline; extensions require
        // a new reason through the deferred event, not an assignment edit.
        if (status === 'deferred' && e.dueMs !== dueMs) fail('deferred_deadline_requires_reason');
        responsibleId = e.responsibleId; dueMs = e.dueMs;
        break;
      case 'deferred':
        if ((status !== 'open' && status !== 'deferred') || !responsibleId ||
            priority === 'critical' || priority === 'unclassified' ||
            !time(e.dueMs) || e.dueMs <= e.atMs || !present(e.reason)) fail('invalid_deferral');
        status = 'deferred'; dueMs = e.dueMs; deferredReason = e.reason.trim();
        break;
      case 'repair_started':
        if ((status !== 'open' && status !== 'deferred') || !responsibleId || !present(e.repairRef))
          fail('invalid_repair_start');
        status = 'in_repair'; repairRef = e.repairRef; deferredReason = null;
        break;
      case 'repair_reported':
        if (status !== 'in_repair' || !present(e.evidenceRef)) fail('invalid_repair_report');
        status = 'awaiting_confirmation'; repairEvidenceRef = e.evidenceRef;
        break;
      case 'confirmed':
        if (status !== 'awaiting_confirmation' || !present(e.evidenceRef) || !present(e.reason))
          fail('confirmation_required');
        status = 'resolved'; confirmationRef = e.evidenceRef; resolvedAtMs = e.atMs;
        break;
      case 'reopened':
        if ((status !== 'resolved' && status !== 'awaiting_confirmation') || !present(e.reason))
          fail('invalid_reopen');
        status = 'open'; priority = 'unclassified'; dueMs = null; responsibleId = null;
        repairRef = null; repairEvidenceRef = null; confirmationRef = null; resolvedAtMs = null;
        deferredReason = null;
        break;
      default: fail('unknown_event');
    }
  }
  return { ...key, description, inspectionRef, status, priority, responsibleId, dueMs,
    overdue: status !== 'resolved' && dueMs !== null && asOfMs > dueMs,
    deferredReason, repairRef, repairEvidenceRef, confirmationRef, resolvedAtMs,
    reportedAtMs: events[0].atMs, lastEventAtMs: previous,
    // Preserve original event provenance, even when current fields reset.
    history: events.map(e => ({ ...e })),
    roadworthiness: 'not_assessed' as const };
}
