import test from 'node:test';
import assert from 'node:assert/strict';
import { projectFleetContract, type FleetContractRevision, type FleetContractScope } from '../src/domain/fleetContractPolicy.ts';

const scope: FleetContractScope = { organizationId: 'fleet-1', vehicleId: 'truck-1',
  asOf: '2026-11-30', reminderDays: 10, complete: true };
const row = (patch: Partial<FleetContractRevision> = {}): FleetContractRevision => ({
  organizationId: 'fleet-1', vehicleId: 'truck-1', contractId: 'lease-1', revision: 1,
  kind: 'leasing', state: 'confirmed', evidenceId: 'doc-1', lessorId: 'lessor-1', lesseeId: 'fleet-1',
  startsOn: '2026-01-01', endsBefore: '2026-12-10', repair: 'lessor', maintenance: 'lessee', ...patch,
});
test('confirmed active lease reports separate responsibilities and explicit reminder boundary', () => {
  assert.deepEqual(projectFleetContract(scope, [row()]), {
    status: 'active', contractId: 'lease-1', revision: 1, kind: 'leasing', startsOn: '2026-01-01',
    endsBefore: '2026-12-10', remainingDays: 10, expiry: 'upcoming', repair: 'lessor', maintenance: 'lessee',
  });
  const result = projectFleetContract({ ...scope, reminderDays: 9 }, [row()]);
  assert.equal(result.status === 'active' && result.expiry, 'later');
});
test('confirmed renewal is an immutable new revision, not a second agreement', () => {
  const renewal = row({ revision: 2, evidenceId: 'doc-2', endsBefore: '2027-01-01', repair: 'shared' });
  const result = projectFleetContract(scope, [renewal, row()]);
  assert.equal(result.status, 'active');
  if (result.status === 'active') {
    assert.equal(result.revision, 2);
    assert.equal(result.remainingDays, 32);
    assert.equal(result.repair, 'shared');
  }
  assert.equal(projectFleetContract(scope, [renewal]).status, 'unknown');
  assert.equal(projectFleetContract(scope, [row(), row()]).status, 'unknown');
});
test('end is exclusive and no active lease never implies ownership', () => {
  assert.deepEqual(projectFleetContract({ ...scope, asOf: '2026-12-10' }, [row()]),
    { status: 'no_active_contract', nextStart: null });
  assert.deepEqual(projectFleetContract(scope, [row({ startsOn: '2026-12-01' })]),
    { status: 'no_active_contract', nextStart: '2026-12-01' });
  assert.deepEqual(projectFleetContract(scope, [row(), row({ revision: 2, state: 'withdrawn' })]),
    { status: 'no_active_contract', nextStart: null });
});
test('incomplete evidence, pending amendment and overlapping active contracts fail closed', () => {
  assert.deepEqual(projectFleetContract({ ...scope, complete: false }, []), { status: 'unknown', reason: 'incomplete_source' });
  assert.deepEqual(projectFleetContract(scope, [row({ endsBefore: null })]), { status: 'unknown', reason: 'incomplete_source' });
  assert.deepEqual(projectFleetContract(scope, [row(), row({ revision: 2, state: 'pending', evidenceId: null })]),
    { status: 'unknown', reason: 'unconfirmed_revision' });
  assert.deepEqual(projectFleetContract(scope, [row(), row({ contractId: 'lease-2' })]),
    { status: 'unknown', reason: 'overlapping_contracts' });
});
test('foreign scope, invalid date, missing evidence and unrelated contract party are rejected', () => {
  for (const patch of [
    { organizationId: 'other' }, { vehicleId: 'other' }, { startsOn: '2026-02-30' },
    { evidenceId: null }, { lesseeId: 'other' }, { endsBefore: '2025-01-01' },
  ]) assert.deepEqual(projectFleetContract(scope, [row(patch)]), { status: 'unknown', reason: 'invalid_record' });
});
test('unknown contractual responsibilities remain unknown rather than being inferred', () => {
  const result = projectFleetContract(scope, [row({ kind: 'rental', repair: 'unknown', maintenance: 'shared' })]);
  assert.equal(result.status, 'active');
  if (result.status === 'active') assert.equal(result.repair, 'unknown');
});
