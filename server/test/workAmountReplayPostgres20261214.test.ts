import assert from 'node:assert/strict';
import test from 'node:test';

test('concurrent HTTP amount proposals commit once and permit an intentional correction',async()=>{
  // helpers.setup drops the public schema. Never run this fixture against a
  // shared or production database, even if an environment variable is wrong.
  const url=new URL(process.env.TEST_DATABASE_URL??'postgres://postgres@127.0.0.1:5432/traksos_test');
  assert.equal(url.hostname,'127.0.0.1');
  assert.match(url.pathname,/^\/traksos_test(?:_\w+)?$/);
  const {setup,ok}=await import('./helpers.ts');
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const customer=await t.login('+79995553601','client');
    const master=await t.login('+79995553602','master');
    const stranger=await t.login('+79995553603','master');
    for(const [who,name] of [[master,'Учебный мастер'],[stranger,'Другой учебный мастер']] as const)
      ok(await t.api('PUT','/api/performer/profile',{name,kind:'master',specialties:['electric']},who.token));
    // Only the assigned-order state is a synthetic fixture. The mutation,
    // authorization, pricing, events and notification paths below are real.
    const arrival=new Date(t.clock.now().getTime()-20*60_000);
    const order=await t.db.one<{id:string}>(
      `insert into orders(client_id,created_by,performer_id,service,status,zone_id,location_region,
        estimate,call_out_amount,payment_method,accepted_at,arrived_at,work_started_at)
        values($1,$1,$2,'electric','working','spb','spb',$3,300000,'cash',$4,$4,$4)
        returning id`,
      [customer.id,master.id,{zoneId:'spb',zoneName:'Санкт-Петербург',callOut:300000,hour:250000},arrival]);
    assert.ok(order);
    const route='/api/orders/'+order.id+'/amount';
    const initial={result:'solved',note:'Учебный результат',extras:[{name:'Провод',amount:15000}]};
    const post=(body:unknown=initial,token=master.token)=>t.api('POST',route,body,token);
    const state=()=>t.db.one<{status:string;work_amount:number;amount_proposed_at:Date;result:string;result_note:string;bill:any}>(
      'select status,work_amount,amount_proposed_at,result,result_note,bill from orders where id=$1',[order.id]);
    const counts=async()=>({
      events:(await t.db.one<{n:number}>("select count(*)::int as n from order_events where order_id=$1 and type='amount_proposed'",[order.id]))?.n,
      chat:(await t.db.one<{n:number}>("select count(*)::int as n from chat_messages where order_id=$1 and kind='system'",[order.id]))?.n,
      alerts:(await t.db.one<{n:number}>("select count(*)::int as n from notifications where user_id=$1 and title='Подтвердите сумму' and data->>'orderId'=$2",[customer.id,order.id]))?.n,
    });
    assert.equal((await post(initial,stranger.token)).status,403);
    assert.equal((await post(initial,customer.token)).status,403);
    assert.deepEqual(await counts(),{events:0,chat:0,alerts:0});
    const results=await Promise.all(Array.from({length:6},()=>post()));
    for(const response of results){
      const view=ok(response);
      assert.equal(view.id,order.id);
      assert.equal(view.status,'awaiting_confirmation');
      assert.deepEqual(view.bill.extras,initial.extras);
    }
    const first=await state();
    assert.ok(first);
    assert.equal(first.status,'awaiting_confirmation');
    assert.equal(first.result,'solved');
    assert.equal(first.result_note,initial.note);
    assert.equal(first.work_amount,first.bill.total);
    assert.deepEqual(await counts(),{events:1,chat:1,alerts:1});
    t.clock.advance(90);
    ok(await post());
    assert.deepEqual(await state(),first,'retry must not move the proposal time or bill');
    assert.deepEqual(await counts(),{events:1,chat:1,alerts:1});
    const changed={...initial,extras:[{name:'Провод',amount:20000}]};
    ok(await post(changed));
    const corrected=await state();
    assert.ok(corrected);
    assert.equal(corrected.work_amount,first.work_amount+5000);
    assert.deepEqual(corrected.bill.extras,changed.extras);
    assert.equal(corrected.bill.end,first.bill.end,'the agreed billing end remains frozen');
    assert.notDeepEqual(corrected.amount_proposed_at,first.amount_proposed_at);
    assert.deepEqual(await counts(),{events:2,chat:2,alerts:2});
    const replays=await Promise.all([post(changed),post(changed),post(changed)]);
    replays.forEach(ok);
    assert.deepEqual(await state(),corrected);
    assert.deepEqual(await counts(),{events:2,chat:2,alerts:2});
    assert.equal((await post(changed,stranger.token)).status,403);
    assert.deepEqual(await counts(),{events:2,chat:2,alerts:2});
    const read=async()=>ok(await t.api('GET','/api/orders/'+order.id,undefined,master.token));
    const receipt=(key:string,token=master.token)=>t.api('GET','/api/orders/'+order.id+'/amount-receipts/'+key,undefined,token);
    assert.deepEqual(ok(await receipt('qa-proposal-key-1')),{orderId:order.id,requestKey:'qa-proposal-key-1',received:false});
    assert.equal((await receipt('qa-proposal-key-1',stranger.token)).status,403);
    assert.equal((await receipt('qa-proposal-key-1',customer.token)).status,403);
    const version=(await read()).amountVersion;
    assert.equal(version,'awaiting_confirmation:2');
    const keyed={...changed,extras:[{name:'Провод',amount:25000}],requestKey:'qa-proposal-key-1',expectedVersion:version};
    const keyedResults=await Promise.all([post(keyed),post(keyed)]);
    keyedResults.forEach(ok);
    const nextVersion=(await read()).amountVersion;
    assert.equal(nextVersion,'awaiting_confirmation:3');
    assert.deepEqual(await counts(),{events:3,chat:3,alerts:3});
    assert.equal((await post({...keyed,note:'Другой результат'})).body.error,'amount_request_conflict');
    assert.equal((await post({...keyed,requestKey:'qa-proposal-stale-2',note:'Запоздавшая правка'})).body.error,'amount_version_changed');
    assert.equal((await post({...changed,requestKey:'qa-incomplete-key'})).status,400);
    const newer={...changed,extras:[{name:'Провод',amount:30000}],requestKey:'qa-proposal-key-3',expectedVersion:nextVersion};
    ok(await post(newer));
    const latest=await state();
    const latestVersion=(await read()).amountVersion;
    assert.equal(latestVersion,'awaiting_confirmation:4');
    const replay=ok(await post(keyed));
    assert.deepEqual(replay.bill.extras,newer.extras,'old receipt returns current view, never overwrites it');
    assert.deepEqual(await state(),latest);
    assert.deepEqual(await counts(),{events:4,chat:4,alerts:4});
    // A no-op with a fresh key is also remembered, so it cannot become a
    // mutation after a later correction.
    const alias={...newer,requestKey:'qa-proposal-noop',expectedVersion:latestVersion};
    ok(await post(alias));
    assert.equal((await read()).amountVersion,latestVersion);
    const final={...newer,extras:[{name:'Провод',amount:35000}],requestKey:'qa-proposal-key-4',expectedVersion:latestVersion};
    ok(await post(final));
    assert.deepEqual(ok(await post(alias)).bill.extras,final.extras);
    assert.deepEqual(await counts(),{events:5,chat:5,alerts:5});
    assert.equal((await post(final,stranger.token)).status,403);
    const receipts=await t.db.one<{n:number}>('select count(*)::int as n from order_amount_request_receipts where order_id=$1',[order.id]);
    assert.equal(receipts?.n,4);
    assert.deepEqual(ok(await receipt('qa-proposal-key-1')),{orderId:order.id,requestKey:'qa-proposal-key-1',received:true});
    assert.deepEqual(ok(await receipt('qa-proposal-noop')),{orderId:order.id,requestKey:'qa-proposal-noop',received:true});
    assert.deepEqual(ok(await receipt('qa-proposal-stale-2')),{orderId:order.id,requestKey:'qa-proposal-stale-2',received:false});
    assert.equal((await receipt('qa-proposal-key-1',stranger.token)).status,403);
    assert.deepEqual(await counts(),{events:5,chat:5,alerts:5});
  }finally{await t.close();}
});
