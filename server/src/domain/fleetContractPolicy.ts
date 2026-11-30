// P12-06/07: read-only projection of already authorized, documented contract revisions.
export type ContractKind = 'rental' | 'leasing';
export type Responsibility = 'lessor' | 'lessee' | 'shared' | 'unknown';
export interface FleetContractRevision {
  organizationId: string;
  vehicleId: string;
  contractId: string;
  revision: number;
  kind: ContractKind;
  state: 'confirmed' | 'pending' | 'withdrawn';
  evidenceId: string | null;
  lessorId: string;
  lesseeId: string;
  startsOn: string;
  endsBefore: string | null; // exclusive calendar date; null = no verified end date
  repair: Responsibility;
  maintenance: Responsibility;
}
export interface FleetContractScope {
  organizationId: string;
  vehicleId: string;
  asOf: string; // calendar day supplied by trusted server
  reminderDays: number; // explicit policy, no production default
  complete: boolean;
}
type UnknownReason = 'incomplete_source' | 'invalid_record' | 'conflicting_revision' |
  'unconfirmed_revision' | 'overlapping_contracts';
type ContractProjection =
  | { status: 'unknown'; reason: UnknownReason }
  | { status: 'no_active_contract'; nextStart: string | null }
  | { status: 'active'; contractId: string; revision: number; kind: ContractKind;
      startsOn: string; endsBefore: string | null; remainingDays: number | null;
      expiry: 'unknown' | 'upcoming' | 'later'; repair: Responsibility; maintenance: Responsibility };
const dayMs = 86400000;
function day(value: string): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null;
  const time = Date.parse(value + 'T00:00:00.000Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time / dayMs : null;
}
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 200 && value.trim() === value;
const responsibility = (value: unknown): value is Responsibility =>
  value === 'lessor' || value === 'lessee' || value === 'shared' || value === 'unknown';
const unknown = (reason: UnknownReason): ContractProjection => ({ status: 'unknown', reason });
export function projectFleetContract(scope: FleetContractScope, revisions: readonly FleetContractRevision[]): ContractProjection {
  const asOf = day(scope.asOf);
  if (!id(scope.organizationId) || !id(scope.vehicleId) || asOf === null ||
      !Number.isSafeInteger(scope.reminderDays) || scope.reminderDays < 0 ||
      !Array.isArray(revisions) || revisions.length > 10000) return unknown('invalid_record');
  if (scope.complete !== true) return unknown('incomplete_source');
  const groups = new Map<string, FleetContractRevision[]>();
  for (const row of revisions) {
    if (!row || row.organizationId !== scope.organizationId || row.vehicleId !== scope.vehicleId ||
        !id(row.contractId) || !Number.isSafeInteger(row.revision) || row.revision < 1 ||
        (row.kind !== 'rental' && row.kind !== 'leasing') ||
        !['confirmed', 'pending', 'withdrawn'].includes(row.state) ||
        !id(row.lessorId) || !id(row.lesseeId) || row.lessorId === row.lesseeId ||
        (row.lessorId !== scope.organizationId && row.lesseeId !== scope.organizationId) ||
        !responsibility(row.repair) || !responsibility(row.maintenance)) return unknown('invalid_record');
    const start = day(row.startsOn), end = row.endsBefore === null ? null : day(row.endsBefore);
    if (start === null || (row.endsBefore !== null && (end === null || end <= start)) ||
        (row.state !== 'pending' && !id(row.evidenceId))) return unknown('invalid_record');
    const list = groups.get(row.contractId) ?? [];
    list.push(row);
    groups.set(row.contractId, list);
  }
  const active: FleetContractRevision[] = [];
  let nextStart: string | null = null;
  for (const list of groups.values()) {
    list.sort((a, b) => a.revision - b.revision);
    // Source must include every revision. Never guess which duplicate or missing revision wins.
    if (list.some((row, i) => row.revision !== i + 1)) return unknown('conflicting_revision');
    const latest = list[list.length - 1]!;
    if (latest.state === 'pending') return unknown('unconfirmed_revision');
    if (latest.state === 'withdrawn') continue;
    if (latest.startsOn > scope.asOf) {
      if (nextStart === null || latest.startsOn < nextStart) nextStart = latest.startsOn;
      continue;
    }
    // A missing end date cannot demonstrate a verified active period.
    if (latest.endsBefore === null) return unknown('incomplete_source');
    if (scope.asOf < latest.endsBefore) active.push(latest);
  }
  if (active.length > 1) return unknown('overlapping_contracts');
  if (!active.length) return { status: 'no_active_contract', nextStart };
  const row = active[0]!;
  const end = day(row.endsBefore!);
  const remainingDays = end === null ? null : end - asOf;
  return { status: 'active', contractId: row.contractId, revision: row.revision, kind: row.kind,
    startsOn: row.startsOn, endsBefore: row.endsBefore, remainingDays,
    expiry: remainingDays === null ? 'unknown' : remainingDays <= scope.reminderDays ? 'upcoming' : 'later',
    repair: row.repair, maintenance: row.maintenance };
}
