import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import type { AuthUser } from '../src/http/router.ts';
import type { FleetContractSource } from '../src/services/fleetContractRead.ts';
import { fleetContractCalendar, storeFleetContractReminder } from '../src/services/fleetContractCalendarNotice.ts';

const uid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const actor: AuthUser = { id: uid(1), roles: ['client'], status: 'active', owner_id: null, phone: '', name: null };
const vehicleId = uid(2), org = uid(3), contractId = uid(4);
function fixture() {
  let prefs = [9], available = true, live = true, revision = 1, end = '2026-12-10', writes = 0;
  let day = '2026-11-30';
  const receipts = new Set<string>();
  const q = {
    async query(sql: string) {
      if (sql.includes('select id,brand,model')) return [{ id: vehicleId, brand: 'Truck', model: 'A' }];
      if (sql.includes('insert into notifications')) writes++;
      return [];
    },
    async one(sql: string, args: unknown[]) {
      if (sql.includes('statement_timestamp')) return { day };
      if (sql.includes('from users')) return live ? { id: actor.id } : null;
      if (sql.includes('from vehicles')) return available ? { id: vehicleId } : null;
      if (sql.includes('reminder_preferences')) return { lead_days: prefs };
      if (sql.includes('insert into fleet_contract_reminder_marks')) {
        const key = JSON.stringify(args);
        if (receipts.has(key)) return null;
        receipts.add(key); return { revision };
      }
      throw Error('Unexpected SQL: ' + sql);
    },
  } as unknown as Queryable;
  const db = { driver: 'pg', tx: async <T>(fn: (q: Queryable) => Promise<T>) => fn(q) } as Db;
  const source: FleetContractSource = { async read(actual, scope) {
    assert.equal(actual, q);
    if (!available) return { kind: 'unavailable' };
    return { kind: 'authorized', ownerId: scope.ownerId, vehicleId: scope.vehicleId, organizationId: org,
      complete: true, revisions: Array.from({ length: revision }, (_, i) => ({
        organizationId: org, vehicleId, contractId, revision: i + 1, kind: 'leasing' as const,
        state: 'confirmed' as const, evidenceId: uid(5), lessorId: uid(6), lesseeId: org,
        startsOn: '2026-01-01', endsBefore: end, repair: 'lessor' as const, maintenance: 'lessee' as const,
      })) };
  }};
  return { db, source, writes: () => writes, prefs: (v: number[]) => { prefs = v; },
    unavailable: () => { available = false; }, revoke: () => { live = false; },
    renew: (v: string) => { revision++; end = v; }, date: (v: string) => { day = v; } };
}
test('calendar includes verified inclusive end only, no contract identity or false booking', async () => {
  const f = fixture();
  const r = await fleetContractCalendar(f.db, actor, f.source, '2026-12-01', '2026-12-31');
  assert.equal(r.coverage, 'complete');
  assert.deepEqual(r.items, [{ vehicle_id: vehicleId, kind: 'contract_expiry', contract_kind: 'leasing',
    day: '2026-12-09', brand: 'Truck', model: 'A', source: 'document_confirmed' }]);
  assert.equal((await fleetContractCalendar(f.db, actor, f.source, '2026-12-10', '2026-12-31')).items.length, 0);
  f.unavailable();
  assert.equal((await fleetContractCalendar(f.db, actor, f.source, '2026-12-01', '2026-12-31')).coverage, 'partial');
});
test('existing opt-in lead days, exact date, dedup and renewal recheck', async () => {
  const f = fixture(), run = () => storeFleetContractReminder(f.db, f.source, true, actor.id, vehicleId);
  assert.equal((await storeFleetContractReminder(f.db, f.source, false, actor.id, vehicleId)).status, 'disabled');
  f.prefs([]); assert.equal((await run()).status, 'not_due');
  f.prefs([9]); assert.equal((await run()).stored, true);
  assert.equal((await run()).status, 'existing');
  f.renew('2027-01-01'); assert.equal((await run()).status, 'not_due');
  assert.equal(f.writes(), 1);
  f.date('2026-12-22'); assert.equal((await run()).stored, true);
  assert.equal(f.writes(), 2);
});
test('last contract day triggers zero-day notice, revoked owner cannot receive it', async () => {
  const f = fixture(); f.prefs([0]); f.date('2026-12-09');
  assert.equal((await storeFleetContractReminder(f.db, f.source, true, actor.id, vehicleId)).stored, true);
  f.revoke();
  assert.equal((await storeFleetContractReminder(f.db, f.source, true, actor.id, vehicleId)).status, 'unavailable');
  assert.equal(f.writes(), 1);
});
