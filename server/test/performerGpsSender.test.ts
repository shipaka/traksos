import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canSharePerformerGps,createPerformerGpsSender,type GpsSenderState,type DeviceSample} from '../../web/src/screens/performerGpsSender.ts';

function fixture(){
  let now=1_800_000_000_000,current=true;
  const states:GpsSenderState[]=[];
  const sends:{point:{lat:number;lng:number};signal:AbortSignal;resolve:(v:unknown)=>void;reject:(v:unknown)=>void}[]=[];
  const sender=createPerformerGpsSender({now:()=>now,isCurrent:()=>current,
    notify:s=>states.push(s),send:(point,signal)=>new Promise((resolve,reject)=>sends.push({point,signal,resolve,reject}))});
  const sample=(patch:Partial<DeviceSample>={})=>sender.sample({lat:59,lng:30,at:now,...patch});
  return {sender,states,sends,sample,advance:(ms:number)=>now+=ms,revoke:()=>{current=false;}};
}
test('device location is not displayed as sent until actual server acknowledgment',async()=>{
  const f=fixture(),p=f.sample();
  assert.deepEqual(f.states,['sending']);
  assert.deepEqual(f.sends[0].point,{lat:59,lng:30,sampledAt:1_800_000_000_000});
  f.sends[0].resolve({ok:true});
  await p;
  assert.equal(f.states.at(-1),'ok');
  f.advance(120001);f.sender.tick();
  assert.equal(f.states.at(-1),'stale');
});
test('rejected or malformed response never claims GPS delivery',async()=>{
  const f=fixture(),p=f.sample();
  f.sends[0].resolve({ok:true,accepted:false});await p;
  assert.equal(f.states.at(-1),'rejected');
  f.advance(30000);
  const next=f.sample();f.sends[1].resolve(null);await next;
  assert.equal(f.states.at(-1),'rejected');
});
test('network failure is visible and a fresh later fix can recover',async()=>{
  const f=fixture(),p=f.sample();f.sends[0].reject(Error('offline'));await p;
  assert.equal(f.states.at(-1),'network');
  f.advance(30000);
  const next=f.sample();f.sends[1].resolve({ok:true});await next;
  assert.equal(f.states.at(-1),'ok');
});
test('cached, future, malformed, duplicate and concurrent device samples are not sent',async()=>{
  const f=fixture();
  await f.sample({at:1_799_999_969_999});await f.sample({at:1_800_000_005_001});
  await f.sample({lat:91});await f.sample({lng:NaN});await f.sample({at:1_800_000_000_000.5});
  assert.equal(f.sends.length,0);
  const p=f.sample();await f.sample();f.advance(30000);await f.sample();
  assert.equal(f.sends.length,1);
  f.sends[0].resolve({ok:true});await p;
  await f.sample({at:1_800_000_000_000});
  const next=f.sample();assert.equal(f.sends.length,2);
  f.sends[1].resolve({ok:true});await next;
});
test('logout or unmount aborts in-flight send and suppresses late replies and queued samples',async()=>{
  const f=fixture(),p=f.sample();
  f.revoke();f.sender.stop();assert.equal(f.sends[0].signal.aborted,true);
  f.sends[0].resolve({ok:true});await p;
  f.advance(60000);await f.sample();
  assert.equal(f.sends.length,1);assert.deepEqual(f.states,['sending']);
});
test('position error cancels outstanding send; a new fix can recover without replay',async()=>{
  const f=fixture(),p=f.sample();f.sender.unavailable();
  assert.equal(f.sends[0].signal.aborted,true);
  f.sends[0].resolve({ok:true});await p;assert.equal(f.states.at(-1),'off');
  f.advance(30000);const next=f.sample();f.sends[1].resolve({ok:true});await next;
  assert.equal(f.states.at(-1),'ok');
});


test('foreground GPS scope requires real on-line worker and authorized workspace',()=>{
  const base={mode:'performer',roles:['master'],kind:'master',lineStatus:'online',demo:false};
  for(const routeSection of [undefined,'work','order','menu'])
    assert.equal(canSharePerformerGps({...base,routeSection}),true);
  assert.equal(canSharePerformerGps({...base,roles:['tow'],kind:'tow',lineStatus:'on_job'}),true);
  for(const patch of [{demo:true},{mode:'client'},{roles:['admin','master']},{roles:['moderator','master']},
    {roles:['client']},{kind:'service'},{kind:'ecu'},{lineStatus:'offline'},{lineStatus:'busy'},
    {paused:true},{vacation:true},{routeSection:'preview'},{routeSection:'admin'},{routeSection:'privacy'}]){
    assert.equal(canSharePerformerGps({...base,...patch}),false,JSON.stringify(patch));
  }
});


test('stationary refresh asks for new fixes only after 30 seconds, without concurrent sends',async()=>{
  const f=fixture();
  assert.equal(f.sender.needsRefresh(),false);
  f.advance(29999);assert.equal(f.sender.needsRefresh(),false);
  f.advance(1);assert.equal(f.sender.needsRefresh(),true);
  const sent=f.sample();assert.equal(f.sender.needsRefresh(),false);
  f.advance(31000);assert.equal(f.sender.needsRefresh(),false);
  f.sends[0].resolve({ok:true});await sent;
  assert.equal(f.sender.needsRefresh(),true);
  f.sender.stop();assert.equal(f.sender.needsRefresh(),false);
});


test('late invalid GPS callback cannot downgrade an acknowledged fresh position',async()=>{
  const f=fixture(),p=f.sample();f.sends[0].resolve({ok:true,accepted:true});await p;
  f.advance(31000);
  await f.sample({at:1_800_000_000_000});await f.sample({lat:NaN});
  assert.equal(f.states.at(-1),'ok');assert.equal(f.sends.length,1);
  f.advance(89001);f.sender.tick();assert.equal(f.states.at(-1),'stale');
});

test('malformed explicit acceptance and backwards clock cannot confirm fresh GPS',async()=>{
  const f=fixture();
  for(const accepted of ['false',0,null,{}]){
    const p=f.sample();f.sends.at(-1)!.resolve({ok:true,accepted});await p;
    assert.equal(f.states.at(-1),'rejected');f.advance(30000);
  }
  const p=f.sample();f.sends.at(-1)!.resolve({ok:true,accepted:true});await p;
  assert.equal(f.states.at(-1),'ok');
  f.advance(-6000);f.sender.tick();assert.equal(f.states.at(-1),'stale');
});


test('wall clock rollback resets sampling cadence and allows fresh location without waiting for old clock',async()=>{
  const f=fixture(),p=f.sample();
  f.sends[0].resolve({ok:true});await p;
  f.advance(-3600000);
  f.sender.tick();
  assert.equal(f.states.at(-1),'stale');
  assert.equal(f.sender.needsRefresh(),false);
  await f.sample();
  assert.equal(f.sends.length,1);
  f.advance(29999);assert.equal(f.sender.needsRefresh(),false);
  f.advance(1);assert.equal(f.sender.needsRefresh(),true);
  const next=f.sample();
  assert.equal(f.sends.length,2);
  f.sends[1].resolve({ok:true,accepted:true});await next;
  assert.equal(f.states.at(-1),'ok');
});

test('clock rollback cancels an outstanding location and rejects previous epoch samples',async()=>{
  const f=fixture(),p=f.sample();
  f.advance(-3600000);
  f.sender.tick();
  assert.equal(f.sends[0].signal.aborted,true);
  f.sends[0].resolve({ok:true,accepted:true});await p;
  assert.equal(f.states.at(-1),'stale');
  f.advance(30000);
  await f.sample({at:1_800_000_000_000});
  await f.sample({at:1_800_000_000_000-3600001});
  assert.equal(f.sends.length,1);
  const next=f.sample();
  f.sends[1].resolve({ok:true,accepted:true});await next;
  assert.equal(f.states.at(-1),'ok');
});

test('a clock correction noticed on the response itself cannot confirm an old fix',async()=>{
  const f=fixture(),p=f.sample();
  f.advance(-3600000);
  f.sends[0].resolve({ok:true});await p;
  assert.equal(f.sends[0].signal.aborted,true);
  assert.equal(f.states.at(-1),'stale');
  f.advance(30000);
  assert.equal(f.sender.needsRefresh(),true);
});

test('small clock rollback cannot replay the previous sample and a late failure cannot affect the new request',async()=>{
  const f=fixture(),oldTime=1_800_000_000_000,old=f.sample();
  f.advance(-20_000);
  f.sender.tick();
  assert.equal(f.sends[0].signal.aborted,true);
  f.advance(30_000);
  await f.sample({at:oldTime});
  assert.equal(f.sends.length,1,'an old captured sample in the new time window is not sent again');
  const current=f.sample();
  assert.equal(f.sends.length,2);
  f.sends[0].reject(Error('obsolete'));await old;
  assert.equal(f.states.at(-1),'sending');
  f.sends[1].resolve({ok:true,accepted:true});await current;
  assert.equal(f.states.at(-1),'ok');
});

test('clock rollback discovered through a rejected request starts a new cadence, not a network replay',async()=>{
  const f=fixture(),old=f.sample();
  f.advance(-60_000);
  f.sends[0].reject(Error('obsolete'));await old;
  assert.equal(f.sends[0].signal.aborted,true);
  assert.equal(f.states.at(-1),'stale');
  f.advance(30_000);
  assert.equal(f.sender.needsRefresh(),true);
  assert.equal(f.sends.length,1);
});
