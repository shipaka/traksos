import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { FleetMaintenanceDates } from '../src/services/fleetMaintenanceDates.ts';

test('manual dates retain changes, clear unknown, and keep maintenance and inspection separate', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const owner=await t.login('+79996663601');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    const dates=new FleetMaintenanceDates(t.db);
    assert.deepEqual(await dates.current(owner.id,car.id),[]);
    const first=await dates.record(owner.id,car.id,'maintenance','2027-01-15');
    const repeat=await dates.record(owner.id,car.id,'maintenance','2027-01-15');
    assert.equal(first.id,repeat.id);
    await dates.record(owner.id,car.id,'inspection','2027-02-28');
    const changed=await dates.record(owner.id,car.id,'maintenance','2027-01-20');
    assert.notEqual(first.id,changed.id);
    await dates.record(owner.id,car.id,'maintenance',null);
    const current=await dates.current(owner.id,car.id);
    assert.deepEqual(current.map(r=>[r.kind,r.dueOn,r.source]),[
      ['inspection','2027-02-28','owner_confirmed'],['maintenance',null,'owner_confirmed']]);
    const history=await t.db.query<{due:string|null}>(`select due_on::text as due from fleet_maintenance_date_revisions
      where owner_id=$1 and vehicle_id=$2 and kind='maintenance' order by id`,[owner.id,car.id]);
    assert.deepEqual(history.map(r=>r.due),['2027-01-15','2027-01-20',null]);
    await assert.rejects(()=>dates.record(owner.id,car.id,'inspection','2027-02-29'));
    await assert.rejects(()=>dates.record(owner.id,car.id,'inspection','1899-12-31'));
    await assert.rejects(()=>dates.record(owner.id,car.id,'inspection','9999-12-25'));
    await assert.rejects(()=>dates.record(owner.id,car.id,'insurance' as any,'2027-01-01'));
  } finally {await t.close();}
});

test('live ownership and actor status gate manual dates; transfer does not inherit old owner history', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const a=await t.login('+79996663611');
    const b=await t.login('+79996663612');
    const driver=await t.login('+79996663613','driver');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'Scania',model:'R'},a.token));
    const dates=new FleetMaintenanceDates(t.db);
    await dates.record(a.id,car.id,'maintenance','2027-03-01');
    await assert.rejects(()=>dates.current(b.id,car.id));
    await assert.rejects(()=>dates.record(driver.id,car.id,'maintenance','2027-04-01'));
    await t.db.query("update users set status='blocked' where id=$1",[a.id]);
    await assert.rejects(()=>dates.current(a.id,car.id));
    await t.db.query("update users set status='active' where id=$1",[a.id]);
    // Synthetic ownership transition; not an implementation of legal transfer.
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,b.id]);
    await assert.rejects(()=>dates.current(a.id,car.id));
    assert.deepEqual(await dates.current(b.id,car.id),[]);
    await dates.record(b.id,car.id,'maintenance','2027-05-01');
    assert.equal((await dates.current(b.id,car.id))[0]?.dueOn,'2027-05-01');
    const old=await t.db.one<{due:string}>('select due_on::text as due from fleet_maintenance_date_revisions where owner_id=$1 and vehicle_id=$2',[a.id,car.id]);
    assert.equal(old?.due,'2027-03-01');
  } finally {await t.close();}
});
