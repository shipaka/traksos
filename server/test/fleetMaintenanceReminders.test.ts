import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {FleetMaintenanceDates} from '../src/services/fleetMaintenanceDates.ts';
import {setFleetReminderDays,storeFleetReminderBatch} from '../src/services/fleetMaintenanceReminders.ts';

test('explicit preferences, concurrent dedup, latest revision and opt-out govern durable inbox', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996663801');
    const driver=await t.login('+79996663802','driver');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    const dates=new FleetMaintenanceDates(t.db);
    const day=await t.db.one<{today:string;week:string;later:string}>(`select
      ((now() at time zone 'Europe/Moscow')::date)::text as today,
      ((now() at time zone 'Europe/Moscow')::date+7)::text as week,
      ((now() at time zone 'Europe/Moscow')::date+8)::text as later`);
    assert.ok(day);
    await dates.record(owner.id,car.id,'maintenance',day.week);
    assert.equal((await storeFleetReminderBatch(t.db,owner.id)).stored,0);
    await assert.rejects(()=>setFleetReminderDays(t.db,driver.id,[7]));
    await assert.rejects(()=>setFleetReminderDays(t.db,owner.id,[-1]));
    assert.deepEqual(await setFleetReminderDays(t.db,owner.id,[0,7,7]),[7,0]);
    const both=await Promise.all([storeFleetReminderBatch(t.db,owner.id),storeFleetReminderBatch(t.db,owner.id)]);
    assert.equal(both.reduce((sum,r)=>sum+r.stored,0),1);
    assert.equal((await storeFleetReminderBatch(t.db,owner.id)).stored,0);
    await dates.record(owner.id,car.id,'inspection',day.today);
    await dates.record(owner.id,car.id,'inspection',day.later);
    assert.equal((await storeFleetReminderBatch(t.db,owner.id)).stored,0,'older due date must not reappear');
    await dates.record(owner.id,car.id,'inspection',day.today);
    await setFleetReminderDays(t.db,owner.id,[]);
    assert.equal((await storeFleetReminderBatch(t.db,owner.id)).stored,0);
    await setFleetReminderDays(t.db,owner.id,[0]);
    assert.equal((await storeFleetReminderBatch(t.db,owner.id)).stored,1);
    const notices=await t.db.query<{user_id:string}>(`select user_id from notifications where kind='fleet_maintenance_due'`);
    assert.deepEqual(notices.map(n=>n.user_id),[owner.id,owner.id]);
  }finally{await t.close();}
});

test('bounded batch, transfer and revoked actor never publish stale reminders', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996663811'),b=await t.login('+79996663812');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'Scania',model:'R'},a.token));
    const dates=new FleetMaintenanceDates(t.db);
    const day=await t.db.one<{today:string}>(`select ((now() at time zone 'Europe/Moscow')::date)::text as today`);
    assert.ok(day);
    await setFleetReminderDays(t.db,a.id,[0]);
    await setFleetReminderDays(t.db,b.id,[0]);
    await dates.record(a.id,car.id,'maintenance',day.today);
    await dates.record(a.id,car.id,'inspection',day.today);
    assert.deepEqual(await storeFleetReminderBatch(t.db,a.id,1),{examined:1,stored:1,truncated:true});
    await t.db.query("update users set status='blocked' where id=$1",[a.id]);
    assert.equal((await storeFleetReminderBatch(t.db,a.id)).stored,0);
    await t.db.query("update users set status='active' where id=$1",[a.id]);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,b.id]);
    assert.equal((await storeFleetReminderBatch(t.db,a.id)).stored,0);
    assert.equal((await storeFleetReminderBatch(t.db,b.id)).stored,0);
    await dates.record(b.id,car.id,'maintenance',day.today);
    assert.equal((await storeFleetReminderBatch(t.db,b.id)).stored,1);
  }finally{await t.close();}
});
