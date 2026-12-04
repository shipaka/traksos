// Actual disposable PostgreSQL and admin HTTP read/export. No payment writes.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('admin evidence windows keep recent history and independent latest stage itemization', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79997809531');
    const order=ok(await t.api('POST','/api/orders',{
      service:'electric',zoneId:'spb',description:'Синтетическая история обращения'
    },client.token)).order;
    const endpoint='/api/admin/cases/'+order.id;
    const read=async()=>ok(await t.api('GET',endpoint,undefined,admin.token));
    const initial=await read();
    assert.equal(initial.history_windows.events.hasOlder,false);
    assert.equal(initial.history_windows.chat.hasOlder,false);
    await t.db.query("update orders set work_amount=250000,status='completed' where id=$1",[order.id]);
    // Anchor synthetic history after the real API-created rows, not a calendar date.
    const clock=await t.db.one<{epoch:number}>(`select extract(epoch from greatest(clock_timestamp(),
      coalesce((select max(created_at) from order_events where order_id=$1),'-infinity'::timestamptz),
      coalesce((select max(created_at) from chat_messages where order_id=$1),'-infinity'::timestamptz)))::float8 epoch`,[order.id]);
    assert.ok(clock&&Number.isFinite(clock.epoch));
    const fixtureTime=(hours:number)=>new Date(Math.ceil(clock.epoch*1000)+hours*3600000).toISOString();
    const insertBill=async(when:string,bill:unknown)=>t.db.query(
      "insert into order_events(order_id,actor_id,type,data,created_at) values($1,$2,'amount_proposed',$3::jsonb,$4)",
      [order.id,client.id,JSON.stringify({bill}),when]);
    await insertBill(fixtureTime(1),{time:100000,wait:0,extras:[],total:100000});
    await t.db.query(`insert into order_events(order_id,actor_id,type,data,created_at)
      select $1,$2,'history_fixture','{}'::jsonb,$3::timestamptz+n*interval '1 second'
      from generate_series(1,610) n`,[order.id,client.id,fixtureTime(2)]);
    await insertBill(fixtureTime(3),{
      time:200000,wait:10000,extras:[{name:'  =unsafe()',amount:40000}],total:250000
    });
    await t.db.query(`insert into chat_messages(order_id,sender_id,kind,body,created_at)
      select $1,null,'system','Синтетическое сообщение '||n,$2::timestamptz+n*interval '1 second'
      from generate_series(1,510) n`,[order.id,fixtureTime(3)]);
    const current=await read();
    assert.equal(current.events.length,600);
    assert.equal(current.chat.length,500);
    assert.equal(current.history_windows.events.hasOlder,true);
    assert.equal(current.history_windows.chat.hasOlder,true);
    assert.equal(current.events.at(-1).type,'amount_proposed');
    assert.equal(current.chat.at(-1).body,'Синтетическое сообщение 510');
    assert.equal(current.chat[0].body,'Синтетическое сообщение 11');
    const checkBill=(detail:any)=>{
      const items=detail.stages.find((s:any)=>s.id===order.id).recorded_items;
      assert.equal(items.workVerified,true);
      assert.deepEqual(items.lines.filter((l:any)=>l.kind!=='callout').map((l:any)=>l.amount),[200000,10000,40000]);
    };
    checkBill(current);
    // Even the latest proposal may age out of the displayed timeline. The
    // latest financial source must remain independently accessible.
    await t.db.query(`insert into order_events(order_id,actor_id,type,data,created_at)
      select $1,$2,'history_fixture','{}'::jsonb,$3::timestamptz+n*interval '1 second'
      from generate_series(1,610) n`,[order.id,client.id,fixtureTime(4)]);
    const aged=await read();
    assert.equal(aged.events.length,600);
    assert.ok(aged.events.every((e:any)=>e.type!=='amount_proposed'));
    checkBill(aged);
    // Two tied timestamps verify the DB-native tuple ordering and no duplicates.
    await t.db.query(`insert into chat_messages(order_id,sender_id,kind,body,created_at)
      values($1,null,'system','Tie A',$2::timestamptz+interval '1 microsecond'),
            ($1,null,'system','Tie B',$2::timestamptz+interval '1 microsecond')`,[order.id,fixtureTime(5)]);
    const page=async(kind:string,before:string|null=null)=>ok(await t.api('GET',
      endpoint+'/history?'+new URLSearchParams({kind,limit:'100',...(before?{before}:{})}),undefined,admin.token));
    for(const kind of ['events','chat']){
      const seen=new Set<string>();
      let cursor:string|null=null, count=0;
      do{
        const result=await page(kind,cursor);
        assert.equal(result.rootId,order.id);
        assert.equal(result.kind,kind);
        assert.ok(result.items.length<=100);
        for(const item of result.items){
          assert.equal(item.order_id,order.id);
          assert.ok(!seen.has(item.id),'history must not duplicate rows');
          seen.add(item.id);
        }
        count+=result.items.length;
        assert.equal(result.hasMore,typeof result.nextBefore==='string');
        if(result.hasMore)assert.equal(result.nextBefore,result.items[0].id);
        cursor=result.nextBefore;
        assert.ok(count<2000,'cursor loop');
      }while(cursor);
      const table=kind==='events'?'order_events':'chat_messages';
      const total=await t.db.one<{n:number}>('select count(*)::int n from '+table+' where order_id=$1',[order.id]);
      assert.equal(count,total?.n);
    }
    const chatPage=await page('chat');
    assert.ok(chatPage.items.some((m:any)=>m.body==='Tie A'));
    assert.ok(chatPage.items.some((m:any)=>m.body==='Tie B'));
    const other=ok(await t.api('POST','/api/orders',{
      service:'electric',zoneId:'spb',description:'Другое синтетическое обращение'
    },client.token)).order;
    assert.equal((await t.api('GET','/api/admin/cases/'+other.id+'/history?kind=chat&before='+chatPage.nextBefore,undefined,admin.token)).status,400);
    assert.equal((await t.api('GET',endpoint+'/history?kind=chat&before=invalid',undefined,admin.token)).status,400);
    assert.equal((await t.api('GET',endpoint+'/history?kind=events&limit=101',undefined,admin.token)).status,400);
    assert.equal((await t.api('GET',endpoint+'/history?kind=wrong',undefined,admin.token)).status,400);
    assert.equal((await t.api('GET',endpoint+'/history?kind=chat',undefined,client.token)).status,403);
    const historyAudit=await t.db.one<{n:number}>(
      "select count(*)::int n from audit_log where action='admin.case_history_view' and target=$1",[order.id]);
    assert.ok((historyAudit?.n??0)>1);
    const exported=ok(await t.api('GET',endpoint+'/export',undefined,admin.token));
    assert.ok(exported.csv.includes("'  =unsafe()"));
    assert.ok(exported.csv.includes('40000'));
    assert.match(exported.notice,/Не является/);
    assert.equal((await t.api('GET',endpoint,undefined,client.token)).status,403);
    assert.equal((await t.api('GET',endpoint+'/export',undefined,client.token)).status,403);
    const audits=await t.db.query("select action from audit_log where target=$1 and action in ('admin.case_view','admin.case_export')",[order.id]);
    assert.ok(audits.some((x:any)=>x.action==='admin.case_export'));
    assert.ok(audits.some((x:any)=>x.action==='admin.case_view'));
  }finally{await t.close();}
});

test('vehicle history pages isolate the exact vehicle and exclude stages already in the case',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const owner=await t.login('+79997809541');
    const station=await t.login('+79997809542','service');
    const vehicleId=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А456КМ178'},owner.token)).id;
    const otherVehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А457КМ178'},owner.token)).id;
    const makeOrder=async(vehicleId:string)=>ok(await t.api('POST','/api/orders',{
      service:'electric',zoneId:'spb',vehicleId,description:'Синтетическая история ТС'
    },owner.token)).order;
    const root=await makeOrder(vehicleId);
    const unrelated=await makeOrder(otherVehicle);
    const center=ok(await t.api('PUT','/api/base',{
      name:'Тестовая СТО',address:'Санкт-Петербург, Тестовая улица, 1',
      staff:{electric:'own'},accepts:['quick','long']
    },station.token)).center;
    ok(await t.api('POST','/api/admin/services/'+center.id+'/verify',{decision:'approved'},admin.token));
    const booking=ok(await t.api('POST','/api/services/'+center.id+'/book',{
      vehicleId,need:'electric',day:'2026-12-02',arrival:'self'
    },owner.token));
    const foreignBooking=ok(await t.api('POST','/api/services/'+center.id+'/book',{
      vehicleId:otherVehicle,need:'electric',day:'2026-12-02',arrival:'self'
    },owner.token));
    await t.db.query('update service_bookings set from_order_id=$2,case_root_id=null where id=$1',[booking.id,root.id]);
    // Clone only essential non-financial fields from real API fixtures.
    await t.db.query(`insert into orders(client_id,created_by,vehicle_id,service,is_sos,problem,description,address,lat,lng,
      zone_id,night,group_trip,tier,brand,estimate,payment_method,client_fee_pct,destination,cargo,loaded,driver_on_site,
      discount_amount,discount_reason,model,year,site,status,owner_note,
      commission_pct_override,location_region,verified_only,created_at)
      select client_id,created_by,vehicle_id,service,is_sos,problem,description,address,lat,lng,
      zone_id,night,group_trip,tier,brand,estimate,payment_method,client_fee_pct,destination,cargo,loaded,driver_on_site,
      discount_amount,discount_reason,model,year,site,'completed',owner_note,
      commission_pct_override,location_region,verified_only,'2026-11-01T00:00:00Z'::timestamptz
      from orders cross join generate_series(1,101) where id=$1`,[root.id]);
    await t.db.query(`insert into service_bookings(center_id,client_id,created_by,vehicle_id,vehicle,need,when_day,when_time,arrival,comment,status,created_at)
      select center_id,client_id,created_by,vehicle_id,vehicle,need,when_day,when_time,arrival,comment,'closed',
      '2026-11-02T00:00:00Z'::timestamptz from service_bookings cross join generate_series(1,101) where id=$1`,[booking.id]);
    const endpoint='/api/admin/cases/'+root.id;
    const detail=ok(await t.api('GET',endpoint,undefined,admin.token));
    assert.equal(detail.history_windows.vehicle_history.hasOlder,true);
    assert.equal(detail.history_windows.vehicle_history_bookings.hasOlder,true);
    const get=async(kind:string,before?:string)=>ok(await t.api('GET',endpoint+'/history?'+new URLSearchParams({kind,limit:'100',...(before?{before}:{})}),undefined,admin.token));
    for(const [kind,excluded] of [['vehicle_orders',[root.id,unrelated.id]],['vehicle_bookings',[booking.id,foreignBooking.id]]] as const){
      const first=await get(kind);
      assert.equal(first.items.length,100);
      assert.equal(first.hasMore,true);
      const second=await get(kind,first.nextBefore);
      assert.equal(second.items.length,1);
      assert.equal(second.hasMore,false);
      const ids=new Set([...first.items,...second.items].map((x:any)=>x.id));
      assert.equal(ids.size,101);
      for(const id of excluded)assert.ok(!ids.has(id));
      for(const id of excluded)assert.equal((await t.api('GET',endpoint+'/history?'+new URLSearchParams({kind,before:id}),undefined,admin.token)).status,400);
    }
    assert.equal((await t.api('GET',endpoint+'/history?kind=vehicle_bookings',undefined,owner.token)).status,403);
  }finally{await t.close();}
});
