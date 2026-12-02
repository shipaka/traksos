import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeaseReminderAdminClient,decodeLeaseReminderHealth,type LeaseMonitorIdentity} from '../../web/src/screens/fleetLeaseReminderAdminClient.ts';
const actorId='10000000-0000-4000-8000-000000000001';
const health={businessDay:'2026-12-02',total:6,pending:2,running:1,done:2,exhausted:1,ready:1,expired:1};
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
function fixture(origin='https://traksos.example',apiBase=''){
  let identity:LeaseMonitorIdentity|null={actorId,token:'test-token',authorityEpoch:1},available=true,now=100;
  const requests:{url:string;init:RequestInit;response:ReturnType<typeof deferred<Response>>}[]=[];
  const client=new FleetLeaseReminderAdminClient({identity:()=>identity,available:()=>available,now:()=>now,origin,apiBase,
    fetch:(url,init)=>{const response=deferred<Response>();requests.push({url,init,response});return response.promise;}});
  const reply=(value:unknown=health)=>requests.at(-1)!.response.resolve(new Response(JSON.stringify(value)));
  return {client,requests,reply,advance:(ms:number)=>{now+=ms;},
    replace:()=>{identity={actorId,token:'new-token',authorityEpoch:2};},
    epoch:()=>{identity={actorId,token:'test-token',authorityEpoch:2};},
    logout:()=>{identity=null;},offline:()=>{available=false;}};
}
test('strict aggregate DTO rejects extra fields, invalid days and inconsistent counts',()=>{
  assert.deepEqual(decodeLeaseReminderHealth(health),health);
  for(const change of [{recipientId:actorId},{total:7},{ready:3},{expired:2},{businessDay:'2026-02-30'},{pending:'2'},{total:NaN}]){
    assert.equal(decodeLeaseReminderHealth({...health,...change}),null);
  }
});
test('manual refresh only, exact same-origin bearer, one pending operation and snapshot expiry',async()=>{
  const m=fixture();assert.deepEqual(m.client.view(),{status:'idle'});assert.equal(m.requests.length,0);
  const old=m.client.bind(),p=old.refresh();assert.equal(m.requests.length,1);
  assert.equal(await old.refresh(),false);assert.equal(await m.client.refresh(),false);
  assert.equal(m.requests[0]!.url,'https://traksos.example/api/admin/fleet/lease-reminder-health');
  assert.equal(m.requests[0]!.init.credentials,'omit');assert.equal(m.requests[0]!.init.redirect,'error');
  assert.equal((m.requests[0]!.init.headers as Record<string,string>).authorization,'Bearer test-token');
  m.reply();assert.equal(await p,true);assert.deepEqual(m.client.view(),{status:'ready',value:health});
  m.advance(30_000);assert.deepEqual(m.client.view(),{status:'idle'});assert.equal(m.requests.length,1);
});
test('identity change, authority epoch change, logout or offline reject late success',async()=>{
  for(const change of ['replace','epoch','logout','offline'] as const){
    const m=fixture(),p=m.client.refresh();m[change]();m.client.refreshView();
    assert.equal(m.requests[0]!.init.signal?.aborted,true);
    m.reply();assert.equal(await p,false);assert.notEqual(m.client.view().status,'ready');
  }
});
test('stale action from an old administrator identity cannot dispatch a new request',async()=>{
  const m=fixture(),old=m.client.bind();m.replace();
  assert.equal(await old.refresh(),false);assert.equal(m.requests.length,0);
});
test('explicit invalidation rejects ABA response and blocks new request until old one settles',async()=>{
  const m=fixture(),p=m.client.refresh();m.client.invalidate();
  assert.equal(await m.client.refresh(),false);m.reply();assert.equal(await p,false);
  const next=m.client.refresh();m.reply();assert.equal(await next,true);
});
test('invalid server payload, HTTP failure and unsafe origin never display stale counts',async()=>{
  const m=fixture(),p=m.client.refresh();m.reply({total:6});assert.equal(await p,false);
  assert.deepEqual(m.client.view(),{status:'unavailable'});
  const next=m.client.refresh();m.requests.at(-1)!.response.resolve(new Response('',{status:403}));
  assert.equal(await next,false);assert.deepEqual(m.client.view(),{status:'unavailable'});
  for(const x of [fixture('http://traksos.example'),fixture('https://traksos.example','https://other.example')]){
    assert.equal(await x.client.refresh(),false);assert.equal(x.requests.length,0);
  }
});
test('dispose clears stored snapshot and invalidates outstanding work',async()=>{
  const m=fixture(),p=m.client.refresh();m.client.dispose();m.reply();
  assert.equal(await p,false);assert.deepEqual(m.client.view(),{status:'hidden'});
  assert.equal(await m.client.refresh(),false);
});
