import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {journey} from '../src/services/miniJourney.ts';
import {ok,setup} from './helpers.ts';

const sample={id:randomUUID(),profile:'Scania · G',year:2011,apkVersion:2,
  events:[{ms:0,action:'AUTO'},{ms:25,action:'TX',command:'65B',value:12},{ms:65,action:'NO_REPLY'}]};
test('technical journal only accepts typed chronological events',()=>{
  assert.equal(journey.safeParse(sample).success,true);
  for(const changed of [{plate:'test'},{profile:'WVWZZZ1JZXW000000'},{events:[{ms:0,action:'TX',command:'*608 01 07'}]},
    {events:[{ms:0,action:'RX',raw:'1234'}]},{events:sample.events.slice().reverse()},{events:Array(513).fill(sample.events[0])}]){
    assert.equal(journey.safeParse({...sample,...changed}).success,false);
  }
});
test('linked garage, live private history, admin policy, replay and export',{timeout:120000},async()=>{
  const t=await setup();
  const old=process.env.MINI_SUBSCRIPTIONS_ENABLED,previous=process.env.MINI_JOURNAL_ENABLED;
  process.env.MINI_SUBSCRIPTIONS_ENABLED='true';
  delete process.env.MINI_JOURNAL_ENABLED;
  try{
    const admin=await t.login('+79990000001'),owner=await t.login('+79993334211'),other=await t.login('+79993334212');
    ok(await t.api('POST','/api/admin/mini-subscriptions/'+owner.id,{expiresAt:Date.now()+86400000},admin.token));
    const key=ok(await t.api('POST','/api/me/mini-subscription/key',{},owner.token));
    const endpoint='/api/mini/subscription/journal',ui='/api/admin/mini-research/journal';
    const send=async(path:string,data?:unknown,credential=key.token)=>{
      const r=await fetch(t.base+path,{method:data?'POST':'GET',headers:{'x-mini-subscription-key':credential,'content-type':'application/json'},
        body:data?JSON.stringify(data):undefined});
      return {status:r.status,body:await r.json()};
    };
    assert.equal(ok(await send('/api/mini/subscription?capabilities=diagnostics')).liveReports,true);
    assert.equal(ok(await send(endpoint)).enabled,false);
    assert.equal((await send(endpoint,sample)).status,403);
    process.env.MINI_JOURNAL_ENABLED='true';
    assert.equal((await send(endpoint,sample,'0'.repeat(64))).status,403);
    assert.equal((await send(endpoint,{...sample,vin:'x'})).status,400);
    assert.equal(ok(await send(endpoint,sample)).accepted,sample.id);
    assert.equal(ok(await send(endpoint,sample)).accepted,sample.id);
    assert.equal((await send(endpoint,{...sample,year:2012})).status,409);
    for(const [method,path] of [['GET',ui],['GET',ui+'/export'],['POST',ui+'/policy']] as const)
      assert.equal((await t.api(method,path,method==='POST'?{}:undefined,owner.token)).status,403);
    const policy=(paused:boolean)=>t.api('POST',ui+'/policy',{profile:sample.profile,paused},admin.token);
    ok(await policy(true));
    assert.deepEqual(ok(await send(endpoint)).paused,[sample.profile]);
    const skipped={...sample,id:randomUUID()};
    assert.equal(ok(await send(endpoint,skipped)).skipped,skipped.id);
    const exportData=ok(await t.api('GET',ui+'/export',undefined,admin.token));
    assert.equal(exportData.items.length,1);
    assert.deepEqual(exportData.items[0].payload,sample);
    assert.ok(!JSON.stringify(exportData).includes(owner.id));
    await t.db.query("insert into vehicles(owner_id,brand,model,year,plate) select $1,'Scania','G',2011,'T-'||n from generate_series(1,101) n",[owner.id]);
    assert.equal(ok(await send('/api/mini/garage')).nextOffset,100);
    const page=ok(await send('/api/mini/garage?offset=100'));
    assert.equal(page.items.length,1);
    assert.equal(page.items[0].year,2011);
    const vehicle=page.items[0].id;
    const report={kind:'LIVE_READ',accountId:key.accountId,id:randomUUID(),observedAt:Date.now(),vehicle:'TRUCK',
      garageVehicleId:vehicle,maker:'Scania',model:'G',blockLabel:'Опрос',route:'TRUCK_PORT',format:'UNKNOWN',
      part:'',origin:'AUTOCOM',outcome:'PARTIAL',details:['Список не получен'],apkVersion:2,location:null};
    assert.equal(ok(await send('/api/mini/private-reports',report)).accepted,report.id);
    const list=ok(await t.api('GET','/api/me/mini-reports?vehicleId='+vehicle,undefined,owner.token));
    assert.equal(list.items[0].garage_vehicle_id,vehicle);
    assert.equal(list.items[0].payload.kind,'LIVE_READ');
    assert.equal(ok(await t.api('GET','/api/me/mini-reports',undefined,other.token)).items.length,0);
    ok(await policy(false));
    assert.equal(ok(await send(endpoint,skipped)).accepted,skipped.id);
    assert.equal(ok(await t.api('GET',ui,undefined,admin.token)).items[0].sessions,2);
    await t.db.query('delete from mini_subscriptions where owner_id=$1',[owner.id]);
    assert.equal(ok(await t.api('GET',ui+'/export',undefined,admin.token)).items.length,0);
  }finally{
    if(old===undefined)delete process.env.MINI_SUBSCRIPTIONS_ENABLED;else process.env.MINI_SUBSCRIPTIONS_ENABLED=old;
    if(previous===undefined)delete process.env.MINI_JOURNAL_ENABLED;else process.env.MINI_JOURNAL_ENABLED=previous;
    await t.close();
  }
});
