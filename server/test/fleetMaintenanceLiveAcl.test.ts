import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {FleetMaintenanceDates} from '../src/services/fleetMaintenanceDates.ts';
import {fleetMaintenanceCalendar} from '../src/services/fleetMaintenanceCalendar.ts';
import {getFleetReminderDays,setFleetReminderDays,storeFleetReminderBatch} from '../src/services/fleetMaintenanceReminders.ts';

test('all maintenance surfaces deny deletion-requested and preview accounts even with stale actor identity', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996664081');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    const dates=new FleetMaintenanceDates(t.db);
    const day=await t.db.one<{today:string}>(`select ((now() at time zone 'Europe/Moscow')::date)::text as today`);
    assert.ok(day);
    const first=await dates.record(owner.id,car.id,'maintenance',day.today);
    await setFleetReminderDays(t.db,owner.id,[0]);
    const counts=async()=>t.db.one<{revisions:number;notices:number;marks:number}>(`select
      (select count(*)::int from fleet_maintenance_date_revisions where owner_id=$1) as revisions,
      (select count(*)::int from notifications where user_id=$1 and kind='fleet_maintenance_due') as notices,
      (select count(*)::int from fleet_maintenance_reminder_marks m join fleet_maintenance_date_revisions r on r.id=m.revision_id where r.owner_id=$1) as marks`,[owner.id]);
    const before=await counts();
    for(const flag of ['delete_requested_at','admin_preview_until'] as const){
      // Use a future preview expiry, or a present deletion request.
      await t.db.query(flag==='delete_requested_at'
        ? 'update users set delete_requested_at=now() where id=$1'
        : "update users set admin_preview_until=now()+interval '1 hour' where id=$1",[owner.id]);
      await assert.rejects(()=>dates.current(owner.id,car.id));
      await assert.rejects(()=>dates.record(owner.id,car.id,'maintenance',null,first.id));
      await assert.rejects(()=>getFleetReminderDays(t.db,owner.id));
      await assert.rejects(()=>setFleetReminderDays(t.db,owner.id,[]));
      assert.deepEqual(await fleetMaintenanceCalendar(t.db,owner.id,day.today,day.today),{items:[],truncated:false});
      assert.deepEqual(await storeFleetReminderBatch(t.db,owner.id),{examined:0,stored:0,truncated:false});
      assert.deepEqual(await counts(),before);
      await t.db.query('update users set delete_requested_at=null,admin_preview_until=null where id=$1',[owner.id]);
    }
    assert.equal((await dates.current(owner.id,car.id))[0]?.id,first.id);
    assert.deepEqual(await getFleetReminderDays(t.db,owner.id),[0]);
    assert.equal((await fleetMaintenanceCalendar(t.db,owner.id,day.today,day.today)).items.length,1);
    assert.equal((await storeFleetReminderBatch(t.db,owner.id)).stored,1);
  }finally{await t.close();}
});
