import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {defaultSchedule} from '../src/domain/schedule.ts';

test('scheduled offline transition rechecks a changed schedule and rolls back release failure', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const customer=await t.login('+79996733741'),master=await t.login('+79996733742','master');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric']},master.token));
    const order=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,zone_id,status,estimate)
      values($1,$1,'consult','spb','searching',$2::jsonb) returning id`,
      [customer.id,JSON.stringify({callOut:150000})]);
    assert.ok(order);
    const off={...defaultSchedule,on:true,from:'08:00',to:'09:00',phoneTo:'10:00'};
    await t.db.query("update performer_profiles set line_status='online',schedule=$2,off_schedule_until=null where user_id=$1",[master.id,off]);
    await t.db.query("insert into order_dispatch(order_id,performer_id,rank,status,ring_until) values($1,$2,1,'ringing',$3)",
      [order.id,master.id,new Date(t.clock.now().getTime()+60000)]);
    t.app.orders.ringNext=async()=>{};
    const state=async()=>({
      line:(await t.db.one('select line_status from performer_profiles where user_id=$1',[master.id]))?.line_status,
      call:(await t.db.one('select status from order_dispatch where order_id=$1 and performer_id=$2',[order.id,master.id]))?.status
    });
    const notices=()=>t.app.hub.log.filter(l=>l.userId===master.id&&l.event.type==='line_status'&&l.event.lineStatus==='offline').length;
    const baseline=notices();
    // Interpose a committed manual override after the actual scan, before the
    // service can acquire the row lock. No timing sleeps or mock SQL results.
    const original=t.db.query;
    let changed=false;
    t.db.query=async<T>(sql:string,params?:unknown[]):Promise<T[]>=>{
      const result=await original<T>(sql,params);
      if(!changed&&sql.includes("where (schedule->>'on')::boolean")){
        changed=true;
        await original("update performer_profiles set off_schedule_until=$2 where user_id=$1",
          [master.id,new Date(t.clock.now().getTime()+3600000)]);
      }
      return result;
    };
    try{await t.app.orders.tick();}finally{t.db.query=original;}
    assert.equal(changed,true);
    assert.deepEqual(await state(),{line:'online',call:'ringing'});
    assert.equal(notices(),baseline);
    await t.db.query('update performer_profiles set off_schedule_until=null where user_id=$1',[master.id]);
    // Failure in the invitation release must roll the line change back too.
    await t.db.exec(`create function fixture_fail_scheduled_release() returns trigger language plpgsql as $$ begin
      if new.status='cancelled' and old.status='ringing' then raise exception 'fixture release failure'; end if;
      return new; end $$;
      create trigger fixture_fail_scheduled_release before update on order_dispatch for each row execute function fixture_fail_scheduled_release();`);
    try{
      await assert.rejects(t.app.orders.tick(),/fixture release failure/);
      assert.deepEqual(await state(),{line:'online',call:'ringing'});
      assert.equal(notices(),baseline);
    }finally{
      await t.db.exec('drop trigger fixture_fail_scheduled_release on order_dispatch; drop function fixture_fail_scheduled_release();');
    }
    await Promise.all([t.app.orders.tick(),t.app.orders.tick()]);
    assert.deepEqual(await state(),{line:'offline',call:'cancelled'});
    assert.equal(notices(),baseline+1);
    await t.app.orders.tick();
    assert.equal(notices(),baseline+1);
  }finally{await t.close();}
});
