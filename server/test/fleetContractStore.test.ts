import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import type { AuthUser } from '../src/http/router.ts';
import { FleetContractStore, type FleetContractAuthorization, type FleetContractPayload } from '../src/services/fleetContractStore.ts';
import { projectFleetContract } from '../src/domain/fleetContractPolicy.ts';

const uid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const key = { organizationId: uid(1), vehicleId: uid(2), contractId: uid(3) };
const actor: AuthUser = { id: uid(4), phone: '', name: null, status: 'active', roles: ['client'], owner_id: null };
const payload: FleetContractPayload = { kind: 'leasing', state: 'confirmed', evidenceId: uid(5),
  lessorId: uid(6), lesseeId: key.organizationId, startsOn: '2026-01-01', endsBefore: '2026-12-10',
  repair: 'lessor', maintenance: 'lessee' };
const initial = { requestId: uid(7), expectedVersion: 0, effectiveOn: '2026-01-01', payload };
type Row = { contract_id: string; revision: number; request_id: string; actor_id: string; effective_on: string; payload: unknown };
function fixture() {
  const rows: Row[] = [];
  let stream = false, writes = 0, permit = true, complete = true, readCalls = 0, writeChecks = 0;
  const q = {
    async query(sql: string, args: unknown[]) {
      if (sql.includes('insert into fleet_contract_streams')) { stream = true; return []; }
      if (sql.includes('insert into fleet_contract_revisions')) {
        writes++; rows.push({ contract_id: String(args[2]), revision: Number(args[3]), request_id: String(args[4]),
          actor_id: String(args[5]), effective_on: String(args[6]), payload: JSON.parse(String(args[7])) }); return [];
      }
      if (sql.includes('left join')) { readCalls++; assert.deepEqual(args, [key.organizationId, key.vehicleId]); }
      return rows.slice();
    },
    async one(sql: string, args: unknown[]) {
      assert.match(sql, /for update/); assert.deepEqual(args, [key.organizationId, key.vehicleId, key.contractId]);
      return stream ? { contract_id: key.contractId } : null;
    },
  } as unknown as Queryable;
  const db = { driver: 'pg', tx: async <T>(fn: (q: Queryable) => Promise<T>) => fn(q) } as Db;
  const acl: FleetContractAuthorization = {
    async authorizeAppend(actual, user, scope) {
      writeChecks++; assert.equal(actual, q); assert.equal(user.id, actor.id); assert.deepEqual(scope, key);
      if (!permit) throw new Error('denied');
    },
    async resolveRead(actual, scope) {
      assert.equal(actual, q); assert.equal(scope.ownerId, actor.id);
      return permit ? { organizationId: key.organizationId, complete } : null;
    },
  };
  return { rows, q, db, acl, setPermit: (v: boolean) => { permit = v; }, setComplete: (v: boolean) => { complete = v; },
    stats: () => ({ writes, readCalls, writeChecks }) };
}
const httpStatus = (n: number) => (e: unknown) =>
  typeof e === 'object' && e !== null && 'status' in e && e.status === n;
const scope = { ownerId: actor.id, vehicleId: key.vehicleId, asOf: '2026-11-30' };

test('appends full revisions, exact request retry does not duplicate, stale and altered commands conflict', async () => {
  const f = fixture(), store = new FleetContractStore(f.db, f.acl);
  assert.deepEqual(await store.append(actor, key, initial), { revision: 1, replayed: false });
  assert.deepEqual(await store.append(actor, key, initial), { revision: 1, replayed: true });
  await assert.rejects(store.append(actor, key, { ...initial, payload: { ...payload, repair: 'shared' } }), httpStatus(409));
  await assert.rejects(store.append(actor, key, { ...initial, requestId: uid(8) }), httpStatus(409));
  assert.equal(f.stats().writes, 1);
  assert.equal(f.stats().writeChecks, 4);
  f.setPermit(false);
  await assert.rejects(store.append(actor, key, initial), /denied/);
});

test('future amendment does not replace operative version before its effective date', async () => {
  const f = fixture(), store = new FleetContractStore(f.db, f.acl);
  await store.append(actor, key, initial);
  await store.append(actor, key, { requestId: uid(8), expectedVersion: 1, effectiveOn: '2026-12-01',
    payload: { ...payload, endsBefore: '2027-01-01' } });
  for (const [asOf, revision] of [['2026-11-30', 1], ['2026-12-01', 2]] as const) {
    const snapshot = await store.read(f.q, { ...scope, asOf });
    assert.equal(snapshot.kind, 'authorized');
    if (snapshot.kind !== 'authorized') throw new Error('no source');
    const result = projectFleetContract({ organizationId: key.organizationId, vehicleId: key.vehicleId,
      complete: true, asOf, reminderDays: 10 }, snapshot.revisions);
    assert.equal(result.status, 'active');
    if (result.status === 'active') assert.equal(result.revision, revision);
  }
  await assert.rejects(store.append(actor, key, { ...initial, requestId: uid(9), expectedVersion: 2,
    effectiveOn: '2026-11-01' }), httpStatus(409));
});

test('missing authorization and incomplete coverage never read rows or imply ownership', async () => {
  const f = fixture(), store = new FleetContractStore(f.db, f.acl);
  assert.deepEqual(await new FleetContractStore(f.db).read(f.q, scope), { kind: 'unavailable' });
  await assert.rejects(new FleetContractStore(f.db).append(actor, key, initial), httpStatus(403));
  f.setComplete(false);
  assert.deepEqual(await store.read(f.q, scope), { kind: 'unavailable' });
  f.setComplete(true); f.setPermit(false);
  assert.deepEqual(await store.read(f.q, scope), { kind: 'unavailable' });
  assert.equal(f.stats().readCalls, 0);
});

test('invalid input and corrupt history fail closed', async () => {
  const f = fixture(), store = new FleetContractStore(f.db, f.acl);
  for (const patch of [{ endsBefore: '2026-02-30' }, { evidenceId: null }, { lesseeId: uid(10) }])
    await assert.rejects(store.append(actor, key, { ...initial, payload: { ...payload, ...patch } }), httpStatus(400));
  await store.append(actor, key, initial);
  f.rows[0]!.revision = 2;
  assert.deepEqual(await store.read(f.q, scope), { kind: 'unavailable' });
  assert.equal(f.stats().writes, 1);
});
