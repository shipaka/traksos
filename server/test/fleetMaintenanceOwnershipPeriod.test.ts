import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {FleetMaintenanceDates} from '../src/services/fleetMaintenanceDates.ts';
import {fleetMaintenanceCalendar} from '../src/services/fleetMaintenanceCalendar.ts';
import {setFleetReminderDays,storeFleetReminderBatch} from '../src/services/fleetMaintenanceReminders.ts';

test('ownership round trip preserves historical dates without restoring old evidence or reminders',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664091'),b=await t.login('+79996664092');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const dates=new FleetMaintenanceDates(t.db);
    const day=await t.db.one<{today:string}>(`select ((now() at time zone 'Europe/Moscow')::date)::text as today`);
    assert.ok(day);
    await setFleetReminderDays(t.db,a.id,[0]);
    await setFleetReminderDays(t.db,b.id,[0]);
    const first=await dates.record(a.id,car.id,'maintenance',day.today);
    const inspection=await dates.record(a.id,car.id,'inspection',day.today);
    await t.db.query('update vehicles set owner_id=owner_id where id=$1',[car.id]);
    assert.equal((await dates.current(a.id,car.id)).length,2);
    assert.equal((await storeFleetReminderBatch(t.db,a.id,1)).stored,1);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,b.id]);
    await assert.rejects(()=>dates.current(a.id,car.id));
    assert.deepEqual(await dates.current(b.id,car.id),[]);
    const second=await dates.record(b.id,car.id,'maintenance',day.today,null);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,a.id]);
    assert.deepEqual(await dates.current(a.id,car.id),[]);
    assert.deepEqual(await fleetMaintenanceCalendar(t.db,a.id,day.today,day.today),{items:[],truncated:false});
    assert.equal((await storeFleetReminderBatch(t.db,a.id)).stored,0);
    await assert.rejects(()=>dates.record(a.id,car.id,'maintenance',day.today,first.id));
    const fresh=await dates.record(a.id,car.id,'maintenance',day.today,null);
    assert.notEqual(fresh.id,first.id);
    assert.deepEqual((await dates.current(a.id,car.id)).map(x=>x.id),[fresh.id]);
    assert.equal((await fleetMaintenanceCalendar(t.db,a.id,day.today,day.today)).items[0]?.id,fresh.id);
    assert.equal((await storeFleetReminderBatch(t.db,a.id)).stored,1);
    assert.equal((await storeFleetReminderBatch(t.db,a.id)).stored,0);
    const history=await t.db.query<{id:string;due:string;invalidated:boolean}>(`select id::text,due_on::text as due,invalidated_at is not null as invalidated
      from fleet_maintenance_date_revisions where vehicle_id=$1 order by id`,[car.id]);
    assert.deepEqual(history,[
      {id:first.id,due:day.today,invalidated:true},
      {id:inspection.id,due:day.today,invalidated:true},
      {id:second.id,due:day.today,invalidated:true},
      {id:fresh.id,due:day.today,invalidated:false}]);
    assert.equal((await t.db.one<{n:number}>(`select count(*)::int n from notifications where user_id=$1 and kind='fleet_maintenance_due'`,[a.id]))?.n,2);
  }finally{await t.close();}
});
