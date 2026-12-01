import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok } from './helpers.ts';
import { FleetDefectSheetService } from '../src/services/fleetDefectSheet.ts';
import { registerFleetDefectSheetRoutes } from '../src/http/fleetDefectSheetRoutes.ts';
import { Router, HttpError, type AuthUser } from '../src/http/router.ts';

const actor = (id: string, roles = ['client']): AuthUser =>
  ({ id, roles, owner_id: null, status: 'active', phone: '', name: null });
const status = (n: number) => (e: unknown) => e instanceof HttpError && e.status === n;
const observation = { observedAt: '2026-11-30T12:00:00Z', outcome: 'defects_recorded',
  defects: [{ id: 'd1', component: 'Пневмосистема', description: 'Проверить утечку' }] };

test('P9-04 persists revisions and atomically fences replay, concurrent updates and live scope',
  { timeout: 60000 }, async () => {
    const t = await setup();
    try {
      const owner = await t.login('+79996665271');
      const other = await t.login('+79996665272');
      const car = ok(await t.api('POST', '/api/vehicles', { brand: 'Scania', model: 'R', year: 2018 }, owner.token));
      const u = actor(owner.id), stranger = actor(other.id);
      const service = new FleetDefectSheetService(t.db, () => new Date('2026-12-01T10:00:00Z'));
      const key = randomUUID();
      const command = { kind: 'create' as const, observation };
      const [a,b] = await Promise.all([service.mutate(u, car.id, key, command),
        service.mutate(u, car.id, key, command)]);
      assert.equal(a.item.sheetId, b.item.sheetId);
      assert.equal(Number(a.replayed) + Number(b.replayed), 1);
      const sheetId = a.item.sheetId;
      await assert.rejects(service.mutate(u, car.id, key,
        { kind: 'create', observation: { ...observation, note: 'changed' } }), status(409));
      await assert.rejects(service.list(stranger, car.id), status(404));
      await assert.rejects(service.history(actor(owner.id, ['driver']), car.id, sheetId), status(403));
      const update = () => service.mutate(u, car.id, randomUUID(),
        { kind: 'revise', sheetId, expectedRevision: 1, observation });
      const outcomes = await Promise.allSettled([update(),update()]);
      assert.equal(outcomes.filter(x => x.status === 'fulfilled').length,1);
      const rejected = outcomes.find(x => x.status === 'rejected');
      assert.ok(rejected?.status === 'rejected' && status(409)(rejected.reason));
      const confirmed = await service.mutate(u,car.id,randomUUID(),
        { kind: 'confirm', sheetId, expectedRevision: 2, note: 'Подтверждён осмотр' });
      assert.equal(confirmed.item.revision,3);
      assert.equal(confirmed.item.status,'confirmed');
      assert.deepEqual((await service.history(u,car.id,sheetId)).items.map(x=>x.revision),[3,2,1]);
      assert.equal((await service.list(u,car.id)).items[0].revision,3);
      await assert.rejects(service.mutate(u,car.id,randomUUID(),{ kind: 'create',
        observation: { ...observation, defects: [{...observation.defects[0],photoIds:[randomUUID()]}] } }),status(400));
      assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from fleet_defect_sheet_revisions'))?.n,3);
      assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from audit_log where action like 'fleet.defect_sheet.%'"))?.n,3);
      // A stale token cannot read after transfer; the recipient does not inherit the record.
      await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,other.id]);
      await assert.rejects(service.history(u,car.id,sheetId),status(404));
      assert.deepEqual((await service.list(stranger,car.id)).items,[]);
      await assert.rejects(service.history(stranger,car.id,sheetId),status(404));
      await t.db.query("update users set status='blocked' where id=$1",[other.id]);
      await assert.rejects(service.list(stranger,car.id),status(403));
      assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from fleet_defect_sheet_revisions'))?.n,3);
    } finally { await t.close(); }
  });

test('P9-04 route registrar exposes only authenticated routes, with explicit mounting',
  () => {
    const r = new Router();
    registerFleetDefectSheetRoutes(r, {} as FleetDefectSheetService);
    const root = '/api/fleet/vehicles/car/defect-sheets';
    for (const [method,path] of [['GET',root],['POST',root],['GET',root+'/sheet'],
      ['PUT',root+'/sheet'],['POST',root+'/sheet/confirm'],
      ['GET',root+'/sheet/photos'],['POST',root+'/sheet/photos'],['GET',root+'/sheet/photos/photo']]) {
      assert.equal(r.match(method,path)?.route.auth,true);
    }
    assert.equal(r.match('DELETE',root+'/sheet'),null);
  });
