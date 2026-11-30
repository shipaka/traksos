import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { Router, type AuthUser } from '../src/http/router.ts';
import { FleetContractRead, type FleetContractSource } from '../src/services/fleetContractRead.ts';
import { registerFleetContractRoutes } from '../src/http/fleetContractRoutes.ts';

const vehicleId = '00000000-0000-4000-8000-000000000001';
const actor: AuthUser = { id: 'owner', phone: '', name: null, roles: ['client'], status: 'active', owner_id: null };
const now = () => new Date('2026-11-29T22:00:00Z'); // 30 Nov in Moscow
const policy = { reminderDays: 10 };
function fixture(live = true, own = true) {
  const calls: string[] = [];
  const q = {
    async query(sql: string) { calls.push(sql); return []; },
    async one(sql: string, args: unknown[]) {
      calls.push(sql);
      if (sql.includes('from users')) { assert.deepEqual(args, [actor.id]); return live ? { id: actor.id } : null; }
      assert.match(sql, /from vehicles.*owner_id=\$2 for share/);
      assert.deepEqual(args, [vehicleId, actor.id]);
      return own ? { id: vehicleId } : null;
    },
  } as unknown as Queryable;
  const db = { driver: 'pg', tx: async <T>(fn: (q: Queryable) => Promise<T>) => fn(q) } as Db;
  return { db, q, calls };
}
const status = (n: number) => (e: unknown) =>
  typeof e === 'object' && e !== null && 'status' in e && e.status === n;
function sourceFor(expected: Queryable): FleetContractSource {
  return { async read(q, scope) {
    assert.equal(q, expected);
    assert.deepEqual(scope, { ownerId: actor.id, vehicleId, asOf: '2026-11-30' });
    return { kind: 'authorized', ownerId: actor.id, organizationId: 'company-current', vehicleId, complete: true,
      revisions: [{ organizationId: 'company-current', vehicleId, contractId: 'private-contract', revision: 1,
        kind: 'leasing', state: 'confirmed', evidenceId: 'private-document', lessorId: 'private-lessor',
        lesseeId: 'company-current', startsOn: '2026-01-01', endsBefore: '2026-12-10', repair: 'lessor', maintenance: 'lessee' }] };
  }};
}
test('uses current Moscow day, existing garage ACL and canonical legal-entity scope', async () => {
  const { db, q, calls } = fixture();
  const result = await new FleetContractRead(db, policy, sourceFor(q), now).read(actor, vehicleId);
  assert.equal(result.status, 'active');
  assert.deepEqual(result.calendar, { kind: 'contract_expiry', vehicleId, day: '2026-12-09',
    confirmedDate: true, reminderCandidate: true });
  assert.equal(result.contract?.remainingDays, 10);
  assert.equal(result.contract?.repair, 'lessor');
  assert.doesNotMatch(JSON.stringify(result), /private-|company-current/);
  assert.match(calls[0], /repeatable read/);
  assert.match(calls[1], /admin_preview_until is null for share/);
});
test('no canonical evidence or policy does not imply absence of a contract', async () => {
  const { db, q } = fixture();
  for (const service of [new FleetContractRead(db, policy, undefined, now),
    new FleetContractRead(db, undefined, sourceFor(q), now),
    new FleetContractRead(db, { reminderDays: -1 }, sourceFor(q), now)]) {
    const result = await service.read(actor, vehicleId);
    assert.equal(result.status, 'unavailable'); assert.equal(result.contract, null); assert.equal(result.calendar, null);
  }
});
test('driver, revoked owner and foreign vehicle cannot invoke the source', async () => {
  let reads = 0;
  const source: FleetContractSource = { async read() { reads++; return { kind: 'unavailable' }; } };
  await assert.rejects(new FleetContractRead(fixture().db, policy, source, now)
    .read({ ...actor, roles: ['driver'] }, vehicleId), status(403));
  await assert.rejects(new FleetContractRead(fixture(false).db, policy, source, now).read(actor, vehicleId), status(403));
  await assert.rejects(new FleetContractRead(fixture(true, false).db, policy, source, now).read(actor, vehicleId), status(404));
  assert.equal(reads, 0);
});
test('source scope mismatch denied; incomplete or foreign organization rows unavailable', async () => {
  const { db, q } = fixture();
  const trusted = sourceFor(q);
  const wrapped = (change: 'scope' | 'incomplete' | 'foreign'): FleetContractSource => ({
    async read(actual, scope) {
      const result = await trusted.read(actual, scope);
      if (result.kind !== 'authorized') return result;
      if (change === 'scope') return { ...result, ownerId: 'other' };
      if (change === 'incomplete') return { ...result, complete: false };
      return { ...result, revisions: result.revisions.map(r => ({ ...r, organizationId: 'previous-company' })) };
    },
  });
  await assert.rejects(new FleetContractRead(db, policy, wrapped('scope'), now).read(actor, vehicleId), status(403));
  for (const change of ['incomplete', 'foreign'] as const) {
    const result = await new FleetContractRead(db, policy, wrapped(change), now).read(actor, vehicleId);
    assert.equal(result.status, 'unavailable');
    assert.equal(result.calendar, null);
  }
});
test('route only registered on explicit enablement, read-only client scope', () => {
  const router = new Router();
  const service = new FleetContractRead(fixture().db, policy, undefined, now);
  const path = '/api/fleet/vehicles/' + vehicleId + '/contract';
  registerFleetContractRoutes(router, service, false);
  assert.equal(router.match('GET', path), null);
  registerFleetContractRoutes(router, service, true);
  assert.deepEqual(router.match('GET', path)?.route.auth, ['client']);
  assert.equal(router.match('GET', path)?.params.vehicleId, vehicleId);
  assert.equal(router.match('POST', path), null);
});
