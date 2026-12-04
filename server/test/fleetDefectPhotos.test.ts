import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok } from './helpers.ts';
import { HttpError, type AuthUser } from '../src/http/router.ts';
import { FleetDefectSheetService } from '../src/services/fleetDefectSheet.ts';
import { parseDefectPhoto, encryptDefectPhoto, decryptDefectPhoto } from '../src/services/fleetDefectPhotoCrypto.ts';

const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=';
const actor = (id: string, roles = ['client']): AuthUser =>
  ({ id, roles, owner_id: null, status: 'active', phone: '', name: null });
const status = (n: number) => (e: unknown) => e instanceof HttpError && e.status === n;
const observation = { observedAt: '2026-11-30T12:00:00Z', outcome: 'defects_recorded',
  defects: [{ id:'d1', component:'Пневмосистема', description:'Следы утечки' }] };

test('photo crypto authenticates content, format and scope', () => {
  const parsed = parseDefectPhoto(dataUrl);
  const row = encryptDefectPhoto({ id:'photo', sheet_id:'sheet', owner_id:'owner', vehicle_id:'vehicle' },
    parsed, 'test-secret');
  assert.notDeepEqual(row.ciphertext,parsed.body);
  assert.deepEqual(decryptDefectPhoto(row,'test-secret').body,parsed.body);
  assert.throws(() => decryptDefectPhoto({...row,owner_id:'other'},'test-secret'),status(400));
  const ciphertext = Buffer.from(row.ciphertext); ciphertext[0] ^= 1;
  assert.throws(() => decryptDefectPhoto({...row,ciphertext},'test-secret'),status(400));
  assert.throws(() => decryptDefectPhoto(row,'wrong-secret'),status(400));
  assert.throws(() => parseDefectPhoto(dataUrl.replace('image/png','image/jpeg')),status(400));
  assert.throws(() => parseDefectPhoto(dataUrl.slice(0,-1)),status(400));
  assert.throws(() => parseDefectPhoto('https://example.test/image.png'),status(400));
  assert.throws(() => parseDefectPhoto('data:image/svg+xml;base64,PHN2Zz4='),status(400));
});

test('photo upload, deduplication, historical linkage and ACL', {timeout:60000}, async () => {
  const t = await setup();
  try {
    const owner=await t.login('+79996665281'), other=await t.login('+79996665282');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'Scania',model:'R',year:2018},owner.token));
    const u=actor(owner.id), stranger=actor(other.id);
    const svc=new FleetDefectSheetService(t.db,()=>new Date('2026-12-01T10:00:00Z'));
    const create=()=>svc.mutate(u,car.id,randomUUID(),{kind:'create',observation});
    const sheet=(await create()).item.sheetId, otherSheet=(await create()).item.sheetId;
    const upload=()=>svc.uploadPhoto(u,car.id,sheet,1,dataUrl);
    const [a,b]=await Promise.all([upload(),upload()]);
    assert.equal(a.id,b.id); assert.equal(Number(a.duplicate)+Number(b.duplicate),1);
    const stored=await t.db.one<{ciphertext:Buffer}>('select ciphertext from fleet_defect_photos where id=$1',[a.id]);
    assert.ok(stored); assert.notDeepEqual(stored.ciphertext,parseDefectPhoto(dataUrl).body);
    assert.deepEqual((await svc.photoFile(u,car.id,sheet,a.id)).body,parseDefectPhoto(dataUrl).body);
    await assert.rejects(svc.photoFile(u,car.id,otherSheet,a.id),status(404));
    await assert.rejects(svc.photoFile(stranger,car.id,sheet,a.id),status(404));
    await assert.rejects(svc.photoFile(actor(owner.id,['driver']),car.id,sheet,a.id),status(403));
    const attached={...observation,defects:[{...observation.defects[0],photoIds:[a.id]}]};
    await assert.rejects(svc.mutate(u,car.id,randomUUID(),{kind:'revise',sheetId:otherSheet,expectedRevision:1,observation:attached}),status(400));
    await svc.mutate(u,car.id,randomUUID(),{kind:'revise',sheetId:sheet,expectedRevision:1,observation:attached});
    await assert.rejects(upload(),status(409));
    await svc.mutate(u,car.id,randomUUID(),{kind:'confirm',sheetId:sheet,expectedRevision:2,note:'Подтверждено'});
    await assert.rejects(svc.uploadPhoto(u,car.id,sheet,3,dataUrl),status(409));
    await svc.mutate(u,car.id,randomUUID(),{kind:'revise',sheetId:sheet,expectedRevision:3,observation});
    const history=await svc.history(u,car.id,sheet);
    assert.deepEqual(history.items[0].observation.defects[0].photoIds,[]);
    assert.deepEqual(history.items[1].observation.defects[0].photoIds,[a.id]);
    assert.deepEqual(await t.db.query('select revision from fleet_defect_revision_photos where photo_id=$1 order by revision',[a.id]),
      [{revision:2},{revision:3}]);
    assert.deepEqual((await svc.photoFile(u,car.id,sheet,a.id)).body,parseDefectPhoto(dataUrl).body);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,other.id]);
    await assert.rejects(svc.photoFile(u,car.id,sheet,a.id),status(404));
    await assert.rejects(svc.photoFile(stranger,car.id,sheet,a.id),status(404));
  } finally { await t.close(); }
});
