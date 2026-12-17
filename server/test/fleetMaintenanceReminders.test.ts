import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok,TEST_DB} from './helpers.ts';
import {createDb} from '../src/db/index.ts';
import {FleetMaintenanceDates} from '../src/services/fleetMaintenanceDates.ts';
import {setFleetReminderDays,storeFleetReminderBatch,createFleetMaintenanceReminderTick} from '../src/services/fleetMaintenanceReminders.ts';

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

test('periodic inbox tick rotates opted-in owners, bounds work and does not duplicate reminders',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996663821'),b=await t.login('+79996663822'),c=await t.login('+79996663823');
    const dates=new FleetMaintenanceDates(t.db);
    const day=await t.db.one<{today:string}>(`select ((now() at time zone 'Europe/Moscow')::date)::text as today`);
    assert.ok(day);
    for(const owner of [a,b,c]){
      const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
      await dates.record(owner.id,car.id,'maintenance',day.today);
      await dates.record(owner.id,car.id,'inspection',day.today);
    }
    await setFleetReminderDays(t.db,a.id,[0]);
    await setFleetReminderDays(t.db,b.id,[0]);
    await setFleetReminderDays(t.db,c.id,[]);
    const tick=createFleetMaintenanceReminderTick(t.db,1,1);
    const parallel=await Promise.all([tick(),tick()]);
    assert.equal(parallel.filter(r=>r.skipped).length,1);
    assert.equal(parallel.reduce((sum,r)=>sum+r.stored,0),1);
    assert.equal((await tick()).stored,1,'next owner gets a turn');
    assert.equal((await tick()).owners,0,'cursor wraps');
    assert.equal((await tick()).stored,1);
    assert.equal((await tick()).stored,1);
    await tick();
    assert.equal((await tick()).stored,0,'no duplicate for first owner');
    assert.equal((await tick()).stored,0,'no duplicate for second owner');
    const rows=await t.db.query<{user_id:string;body:string}>("select user_id,body from notifications where kind='fleet_maintenance_due'");
    assert.equal(rows.length,4);
    for(const owner of [a,b])assert.equal(rows.filter(n=>n.user_id===owner.id).length,2);
    assert.equal(rows.filter(n=>n.user_id===c.id).length,0);
    assert.ok(rows.every(n=>n.body.includes('DAF XF')));
  }finally{await t.close();}
});

test('two persistence workers and a fresh worker never duplicate an opted-in owner notice',{timeout:60000},async()=>{
 const t=await setup();
 const other=await createDb(TEST_DB);
 try{
  const owner=await t.login('+79996663831'), quiet=await t.login('+79996663832');
  const endpoint='/api/fleet/maintenance-reminders';
  const date=(await t.db.one<{today:string}>(`select ((now() at time zone 'Europe/Moscow')::date)::text as today`))!.today;
  const dates=new FleetMaintenanceDates(t.db);
  const a=ok(await t.api('POST','/api/vehicles',{brand:'МАZ',model:'Учебный'},owner.token));
  const b=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'Учебный'},quiet.token));
  await dates.record(owner.id,a.id,'maintenance',date);
  await dates.record(quiet.id,b.id,'maintenance',date);
  assert.deepEqual(ok(await t.api('GET',endpoint,undefined,quiet.token)).leadDays,[]);
  assert.deepEqual(ok(await t.api('PUT',endpoint,{leadDays:[0]},owner.token)).leadDays,[0]);
  const w1=createFleetMaintenanceReminderTick(t.db),w2=createFleetMaintenanceReminderTick(other);
  const both=await Promise.all([w1(),w2()]);
  assert.equal(both.reduce((n,r)=>n+r.failed,0),0);
  assert.equal(both.reduce((n,r)=>n+r.stored,0),1);
  assert.equal((await createFleetMaintenanceReminderTick(other)()).stored,0);
  const rows=await t.db.query<{user_id:string;data:{vehicleId:string};body:string}>("select user_id,data,body from notifications where kind='fleet_maintenance_due'");
  assert.equal(rows.length,1);assert.equal(rows[0].user_id,owner.id);
  assert.equal(rows[0].data.vehicleId,a.id);assert.match(rows[0].body,/Учебный/);
  ok(await t.api('PUT',endpoint,{leadDays:[]},owner.token));
  await dates.record(owner.id,a.id,'inspection',date);
  assert.equal((await createFleetMaintenanceReminderTick(t.db)()).stored,0);
 }finally{await other.close();await t.close();}
});
