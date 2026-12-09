import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

async function profile(t: Awaited<ReturnType<typeof setup>>, admin:{token:string},
  phone:string, kind:'master'|'tow', approved=true) {
  const worker=await t.login(phone,kind);
  ok(await t.api('PUT','/api/performer/profile',{
    kind,name:'Проверка честной статистики',specialties:kind==='master'?['electric']:[],
    taxStatus:'self_employed',inn:'780000000555',
  },worker.token));
  if(approved)ok(await t.api('POST',`/api/admin/performers/${worker.id}/verify`,
    {decision:'approved'},admin.token));
  ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},worker.token));
  return worker;
}

test('live, summary and overview exclude paused, holiday, blocked and unverified workers from online figures',
  {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const active=await profile(t,admin,'+79996663001','master');
    const paused=await profile(t,admin,'+79996663002','master');
    const holiday=await profile(t,admin,'+79996663003','master');
    const blocked=await profile(t,admin,'+79996663004','master');
    const pending=await profile(t,admin,'+79996663005','master',false);
    const tow=await profile(t,admin,'+79996663006','tow');
    await t.db.query('update performer_profiles set paused=true where user_id=$1',[paused.id]);
    await t.db.query(`update performer_profiles
      set extras=coalesce(extras,'{}'::jsonb)||'{"vacation":true}'::jsonb
      where user_id=$1`,[holiday.id]);
    await t.db.query("update users set status='blocked' where id=$1",[blocked.id]);

    const live=ok(await t.api('GET','/api/live',undefined,admin.token));
    assert.equal(live.masters_online,1,'only the usable specialist is online');
    assert.equal(live.tow_online,1,'a genuine approved tow is online');
    const summary=ok(await t.api('GET','/api/admin/summary',undefined,admin.token));
    assert.equal(summary.today.mastersOnline,1);
    assert.equal(summary.today.towOnline,1);
    const overview=ok(await t.api('GET','/api/admin/stats?days=30',undefined,admin.token));
    assert.equal(overview.people.performers_online,2,
      'whole-platform statistics must use same live worker definition');
    assert.ok(overview.people.performers_approved>=5,
      'approval history is separate from operational availability');
    assert.ok(active.id && pending.id && tow.id);
  } finally {await t.close();}
});

test('stats reject impossible periods and include awaiting-owner orders in active counters',
  {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996663101');
    const created=ok(await t.api('POST','/api/orders',{
      service:'electric',zoneId:'spb',paymentMethod:'cash',
    },client.token));
    await t.db.query("update orders set status='awaiting_owner' where id=$1",
      [created.order.id]);
    const stats=ok(await t.api('GET','/api/admin/stats?days=30',undefined,admin.token));
    assert.ok(stats.totals.active>=1,'a draft awaiting fleet owner approval is still active');
    for (const badDays of ['nope','2.5','NaN']) {
      const response=await t.api('GET',`/api/admin/stats?days=${badDays}`,undefined,admin.token);
      assert.equal(response.status,400,'invalid day window must not leak a SQL 500');
    }
    assert.equal((await t.api('GET','/api/admin/stats',
      undefined,client.token)).status,403,'full fleet analytics are admin-only');
  }finally{await t.close();}
});

test('admin live orders prioritize SOS and show newest working orders first',
  {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996663201');
    const ids:string[]=[];
    for(let i=0;i<3;i++){
      const created=ok(await t.api('POST','/api/orders',{
        service:'electric',zoneId:'spb',paymentMethod:'cash',
        description:'Проверка порядка служебного диспетчерского списка',
      },client.token));
      const id=created.order.id as string;
      ids.push(id);
      await t.db.query(`update orders set status='searching',is_sos=$2,
        created_at=now()-$3::int*interval '1 minute',dispatch_started_at=now() where id=$1`,
        [id,i===1,[120,10,5][i]]);
    }
    const list=ok(await t.api('GET','/api/admin/live',undefined,admin.token));
    assert.deepEqual(list.slice(0,3).map((x:any)=>x.id),[ids[1],ids[2],ids[0]],
      'SOS and newer orders first when none needs attention');
    await t.db.query("update orders set dispatch_started_at=now()-interval '2 hours' where id=$1",[ids[0]]);
    const priority=ok(await t.api('GET','/api/admin/live',undefined,admin.token));
    assert.deepEqual(priority.slice(0,2).map((x:any)=>x.id),[ids[1],ids[0]],'approved SOS-first monitoring; overdue stages remain first within each priority group');
    assert.ok(priority[0].active_total>=3);
    assert.ok(priority[0].dispatch_started_at);
    await t.db.query('update orders set case_root_id=$1 where id=$2',[ids[0],ids[2]]);
    const linked=ok(await t.api('GET','/api/admin/live',undefined,admin.token));
    assert.equal(linked.find((o:any)=>o.id===ids[2]).case_root_id,ids[0]);
  }finally{await t.close();}
});

test('online counts exclude revoked and soft-deleted performers, monetary sums exceed int32 safely',
  {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const active=await profile(t,admin,'+79996663301','master');
    const revoked=await profile(t,admin,'+79996663302','master');
    const deleted=await profile(t,admin,'+79996663303','tow');
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[revoked.id]);
    await t.db.query("update users set deleted_at=now() where id=$1",[deleted.id]);
    const live=ok(await t.api('GET','/api/live',undefined,admin.token));
    assert.equal(live.masters_online,1);
    assert.equal(live.tow_online,0);
    const at='2026-12-01T09:00:00Z';
    // Individual ledger entries fit int32; their aggregate legitimately does not.
    await t.db.query("insert into ledger_entries(account,amount,kind,created_at) values ('platform',1500000000,'commission',$1),('platform',1500000000,'commission',$1),('platform',-1200000000,'refund',$1),('platform',-1200000000,'adjustment',$1)",[at]);
    await t.db.query("insert into ledger_entries(account,amount,kind,performer_id,created_at) values ('performer',1500000000,'payment',$1,$2),('performer',1500000000,'payment',$1,$2)",[active.id,at]);
    const summary=ok(await t.api('GET','/api/admin/summary',undefined,admin.token));
    assert.equal(summary.today.mastersOnline,1);
    assert.equal(summary.today.towOnline,0);
    assert.equal(summary.money.platformMonth,600000000);
    assert.equal(summary.money.toPayout,3000000000);
    const overview=ok(await t.api('GET','/api/admin/stats?days=30',undefined,admin.token));
    assert.equal(overview.people.performers_online,1);
    assert.equal(overview.money.platform_income,600000000);
    assert.equal(overview.money.platform_costs,-2400000000);
  }finally{await t.close();}
});
