// Strict, minimal contract-card DTO. No raw documentary or counterparty data.
type Responsibility = 'lessor' | 'lessee' | 'shared' | 'unknown';
type Base = { vehicleId: string; asOf: string; timezone: 'Europe/Moscow' };
export type FleetContractView =
  | (Base & { status: 'unavailable'; contract: null; calendar: null })
  | (Base & { status: 'no_active_contract'; nextStart: string | null; contract: null; calendar: null })
  | (Base & { status: 'active'; contract: {
      kind: 'rental' | 'leasing'; startsOn: string; endsBefore: string; lastContractDay: string;
      remainingDays: number; repair: Responsibility; maintenance: Responsibility;
    }; calendar: { kind: 'contract_expiry'; vehicleId: string; day: string;
      confirmedDate: true; reminderCandidate: boolean } });
const DAY = 86400000;
function object(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function exact(v: Record<string, unknown>, keys: string[]) {
  return Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
}
function date(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000')) return false;
  const ms = Date.parse(v + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v;
}
const ms = (v: string) => Date.parse(v + 'T00:00:00Z');
const resp = (v: unknown): v is Responsibility =>
  v === 'lessor' || v === 'lessee' || v === 'shared' || v === 'unknown';
const baseKeys = ['vehicleId', 'asOf', 'timezone', 'status', 'contract', 'calendar'];
export function decodeFleetContract(value: unknown, vehicleId: string): FleetContractView | null {
  if (!object(value) || value.vehicleId !== vehicleId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(vehicleId) ||
      !date(value.asOf) || value.timezone !== 'Europe/Moscow') return null;
  const base: Base = { vehicleId, asOf: value.asOf, timezone: 'Europe/Moscow' };
  if (value.status === 'unavailable' && exact(value, baseKeys) && value.contract === null && value.calendar === null)
    return { ...base, status: 'unavailable', contract: null, calendar: null };
  if (value.status === 'no_active_contract' && exact(value, [...baseKeys, 'nextStart']) &&
      value.contract === null && value.calendar === null &&
      (value.nextStart === null || (date(value.nextStart) && value.nextStart > base.asOf)))
    return { ...base, status: 'no_active_contract', nextStart: value.nextStart, contract: null, calendar: null };
  if (value.status !== 'active' || !exact(value, baseKeys) || !object(value.contract) || !object(value.calendar))
    return null;
  const c = value.contract, k = value.calendar;
  if (!exact(c, ['kind', 'startsOn', 'endsBefore', 'lastContractDay', 'remainingDays', 'repair', 'maintenance']) ||
      (c.kind !== 'rental' && c.kind !== 'leasing') || !date(c.startsOn) || !date(c.endsBefore) ||
      !date(c.lastContractDay) || c.startsOn > base.asOf || c.endsBefore <= base.asOf ||
      typeof c.remainingDays !== 'number' || !Number.isSafeInteger(c.remainingDays) ||
      c.remainingDays !== (ms(c.endsBefore) - ms(base.asOf)) / DAY ||
      ms(c.endsBefore) - ms(c.lastContractDay) !== DAY ||
      !resp(c.repair) || !resp(c.maintenance)) return null;
  if (!exact(k, ['kind', 'vehicleId', 'day', 'confirmedDate', 'reminderCandidate']) ||
      k.kind !== 'contract_expiry' || k.vehicleId !== vehicleId || k.day !== c.lastContractDay ||
      k.confirmedDate !== true || typeof k.reminderCandidate !== 'boolean') return null;
  return { ...base, status: 'active', contract: { kind: c.kind, startsOn: c.startsOn,
    endsBefore: c.endsBefore, lastContractDay: c.lastContractDay, remainingDays: c.remainingDays,
    repair: c.repair, maintenance: c.maintenance },
    calendar: { kind: 'contract_expiry', vehicleId, day: c.lastContractDay,
      confirmedDate: true, reminderCandidate: k.reminderCandidate } };
}
export function contractDate(value: string) {
  return value.slice(8, 10) + '.' + value.slice(5, 7) + '.' + value.slice(0, 4);
}
export const contractResponsibility: Record<Responsibility, string> = {
  lessor: 'Арендодатель / лизингодатель', lessee: 'Арендатор / лизингополучатель',
  shared: 'Совместная ответственность', unknown: 'Не подтверждено',
};
