// Calendar-only foundation for #342. The caller supplies the vehicle's authorized
// record, a confirmed source and its applicable local civil date. Never infer a
// legal inspection interval, vehicle mileage, or successful maintenance.
export type FleetDueDateSource = 'owner_confirmed' | 'document' | 'integration_confirmed';
export type FleetDueDateStatus = 'unknown' | 'upcoming' | 'due_today' | 'overdue' | 'scheduled';
export type FleetDueDateResult =
  | { status: 'unknown'; daysRemaining: null; reason: 'missing_date' | 'invalid_date' | 'unconfirmed_source' | 'invalid_today' | 'invalid_threshold' }
  | { status: Exclude<FleetDueDateStatus, 'unknown'>; daysRemaining: number; source: FleetDueDateSource };

const DAY_MS = 86_400_000;

function civilDay(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return null;
  const ms = Date.parse(value + 'T00:00:00.000Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return ms / DAY_MS;
}

function confirmedSource(value: unknown): value is FleetDueDateSource {
  return value === 'owner_confirmed' || value === 'document' || value === 'integration_confirmed';
}

/** Lead time is deliberately supplied by the caller, with no unapproved default. */
export function classifyFleetDueDate(input: {
  dueDate: unknown;
  source: unknown;
  today: unknown;
  leadDays: unknown;
}): FleetDueDateResult {
  const today = civilDay(input.today);
  if (today === null) return { status: 'unknown', daysRemaining: null, reason: 'invalid_today' };
  const lead = input.leadDays;
  if (typeof lead !== 'number' || !Number.isSafeInteger(lead) || lead < 0) {
    return { status: 'unknown', daysRemaining: null, reason: 'invalid_threshold' };
  }
  if (input.dueDate === null || input.dueDate === undefined || input.dueDate === '') {
    return { status: 'unknown', daysRemaining: null, reason: 'missing_date' };
  }
  const due = civilDay(input.dueDate);
  if (due === null) return { status: 'unknown', daysRemaining: null, reason: 'invalid_date' };
  if (!confirmedSource(input.source)) return { status: 'unknown', daysRemaining: null, reason: 'unconfirmed_source' };
  const daysRemaining = due - today;
  const status = daysRemaining < 0 ? 'overdue' : daysRemaining === 0 ? 'due_today' : daysRemaining <= lead ? 'upcoming' : 'scheduled';
  return { status, daysRemaining, source: input.source };
}
