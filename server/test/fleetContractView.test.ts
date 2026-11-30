import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFleetContract, contractDate, contractResponsibility } from '../../web/src/screens/fleetContractView.ts';
const id = '00000000-0000-4000-8000-000000000001';
const base = { vehicleId: id, asOf: '2026-11-30', timezone: 'Europe/Moscow' };
const active = { ...base, status: 'active', contract: { kind: 'leasing', startsOn: '2026-01-01',
  endsBefore: '2026-12-10', lastContractDay: '2026-12-09', remainingDays: 10,
  repair: 'lessor', maintenance: 'lessee' },
  calendar: { kind: 'contract_expiry', vehicleId: id, day: '2026-12-09', confirmedDate: true, reminderCandidate: true } };
test('accepts minimal scoped contract and inclusive expiry date', () => {
  assert.deepEqual(decodeFleetContract(active, id), active);
  assert.equal(contractDate('2026-12-09'), '09.12.2026');
  assert.equal(contractResponsibility.unknown, 'Не подтверждено');
});
test('unknown or absent agreement never becomes ownership or a calendar event', () => {
  const unknown = { ...base, status: 'unavailable', contract: null, calendar: null };
  assert.deepEqual(decodeFleetContract(unknown, id), unknown);
  const none = { ...base, status: 'no_active_contract', nextStart: '2027-01-01', contract: null, calendar: null };
  assert.deepEqual(decodeFleetContract(none, id), none);
  assert.equal(decodeFleetContract({ ...none, nextStart: base.asOf }, id), null);
  assert.equal(decodeFleetContract({ ...none, owned: true }, id), null);
});
test('rejects foreign vehicle, malformed dates, contradictory duration and unconfirmed reminder', () => {
  for (const v of [
    { ...active, vehicleId: '00000000-0000-4000-8000-000000000002' },
    { ...active, asOf: '2026-11-31' },
    { ...active, contract: { ...active.contract, remainingDays: 9 } },
    { ...active, contract: { ...active.contract, startsOn: '2026-12-01' } },
    { ...active, contract: { ...active.contract, lastContractDay: '2026-12-10' } },
    { ...active, calendar: { ...active.calendar, confirmedDate: false } },
    { ...active, calendar: { ...active.calendar, day: '2026-12-10' } },
    { ...active, contract: { ...active.contract, evidenceId: 'private' } },
    { ...active, organizationId: 'private' },
  ]) assert.equal(decodeFleetContract(v, id), null);
});
