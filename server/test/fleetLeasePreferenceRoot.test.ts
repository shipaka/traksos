import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeasePreferenceRoot,type LeaseCabinetIdentity} from '../../web/src/screens/fleetLeasePreferenceRoot.ts';
import {FleetLeasePreferenceClient} from '../../web/src/screens/fleetLeasePreferenceClient.ts';
import type {PreferenceGrant} from '../../web/src/screens/fleetLeaseReminderPreferenceEditor.ts';
import type {TimedLeasePreferenceGrant} from '../../web/src/screens/fleetLeasePreferenceTransport.ts';

const actor='10000000-0000-4000-8000-000000000001';
const identity:LeaseCabinetIdentity={actorId:actor,token:'test-token',authorityEpoch:1};
const baseGrant:PreferenceGrant={capability:'fleet_lease_reminder_owner',actorId:actor,
  sessionEpoch:'a'.repeat(64),scopeEpoch:'b'.repeat(64),generation:0,canEdit:true};
const rev='10000000-0000-4000-8000-000000000002',intent='x'.repeat(48);
function deferred<T>(){let finish!:(v:T)=>void;const promise=new Promise<T>(resolve=>{finish=resolve;});return {promise,finish};}
function fixture(){
  let now=100,p:LeaseCabinetIdentity|null={...identity},available=true,reads=0,writes=0,epoch=0;
  let boundary!:(kind:'hard'|'suspend')=>void;
  const discoveries:{generation:number;guard:()=>boolean;d:ReturnType<typeof deferred<TimedLeasePreferenceGrant|null>>}[]=[];
  const saves:ReturnType<typeof deferred<unknown>>[]=[];
  const root=new FleetLeasePreferenceRoot({
    identity:()=>p,available:()=>available,now:()=>now,
    connect(resolve,onBoundary){
      boundary=onBoundary;
      const client=new FleetLeasePreferenceClient({
        now:()=>now,context:()=>({grant:p&&available?resolve(p.token)?.grant??null:null,
          foreground:available,online:available,transportEpoch:epoch}),
        read:async()=>{++reads;return {value:{revision:null,enabled:false,leadDays:[]},intent};},
        save:()=>{++writes;const d=deferred<unknown>();saves.push(d);return d.promise;}
      });
      return {client,discover:async(_actor,generation,guard)=>{
        const d=deferred<TimedLeasePreferenceGrant|null>();discoveries.push({generation,guard,d});return d.promise;
      },dispose:()=>client.dispose()};
    }
  });
  const reply=(overrides:Partial<PreferenceGrant>={})=>{
    const current=discoveries.at(-1)!;
    current.d.finish({grant:{...baseGrant,generation:current.generation,...overrides},expiresAt:now+1000});
  };
  async function activate(overrides:Partial<PreferenceGrant>={}){
    const pending=root.bind().discover();reply(overrides);assert.equal(await pending,true);
  }
  async function dirty(){
    await activate();assert.equal(await root.client.reload(),true);
    assert.equal(root.client.edit({enabled:true,leadDays:[7]}),true);
  }
  return {root,discoveries,saves,reply,activate,dirty,counts:()=>[reads,writes],
    advance:(ms:number)=>{now+=ms;},identity:(v:LeaseCabinetIdentity|null)=>{p=v;root.refresh();},
    suspend:()=>{available=false;++epoch;boundary('suspend');root.client.suspend();},
    resume:()=>{available=true;++epoch;boundary('suspend');root.client.suspend();}};
}
test('mount/bind is passive, discovery single-flight and stale callback cannot repeat',async()=>{
  const m=fixture(),old=m.root.bind();assert.equal(old.status,'unavailable');
  assert.equal(m.discoveries.length,0);
  const a=old.discover();assert.equal(m.root.status(),'discovering');
  assert.equal(await old.discover(),false);assert.equal(await m.root.discover(),false);
  m.reply();assert.equal(await a,true);assert.equal(m.root.status(),'active');
  assert.equal(await old.discover(),false);assert.deepEqual(m.counts(),[0,0]);
});
test('late discovery is discarded after actor, bearer, epoch or explicit ABA invalidation',async()=>{
  for(const changed of [{...identity,token:'other-token'},{...identity,authorityEpoch:2},
    {...identity,actorId:rev},null]){
    const m=fixture(),a=m.root.discover();m.identity(changed);m.reply();
    assert.equal(await a,false);assert.notEqual(m.root.status(),'active');
  }
  const m=fixture(),a=m.root.discover();m.root.invalidate();m.reply();
  assert.equal(await a,false);assert.equal(m.root.status(),'unavailable');
});
test('expired dirty lease drops draft and restores only generic notice after same-scope discovery',async()=>{
  const m=fixture();await m.dirty();m.advance(1000);
  assert.equal(m.root.status(),'unavailable');assert.equal(await m.root.client.save(true),false);
  assert.equal(m.root.client.view().status,'hidden');await m.activate();
  assert.deepEqual(m.root.client.view(),{status:'refresh_required',notice:'draft_lost'});
  assert.equal(await m.root.client.reload(),true);
  const v=m.root.client.view();assert.equal(v.status,'ready');
  if(v.status==='ready')assert.deepEqual(v.draft,{enabled:false,leadDays:[]});
  assert.deepEqual(m.counts(),[2,0]);
});
test('expired pending mutation blocks rediscovery until transport settles and late ACK is not proof',async()=>{
  const m=fixture();await m.dirty();const p=m.root.client.save(true);
  m.advance(1000);assert.equal(m.root.status(),'settling');assert.equal(await m.root.discover(),false);
  m.saves[0]!.finish({status:'saved',value:{revision:rev,enabled:true,leadDays:[7]}});
  assert.equal(await p,false);assert.equal(m.root.status(),'unavailable');await m.activate();
  assert.deepEqual(m.root.client.view(),{status:'refresh_required',notice:'unconfirmed'});
  assert.deepEqual(m.counts(),[1,1]);
});
test('same canonical scope is required; changed scope or parent identity drops generic warning',async()=>{
  for(const change of ['scope','parent','hard'] as const){
    const m=fixture();await m.dirty();m.advance(1000);assert.equal(m.root.status(),'unavailable');
    if(change==='parent')m.identity({...identity,authorityEpoch:2});
    if(change==='hard')m.root.invalidate();
    await m.activate(change==='scope'?{scopeEpoch:'c'.repeat(64)}:{});
    assert.equal(m.root.client.view().status,'unavailable');
  }
});
test('visibility suspension retires capability and demands explicit fresh discovery',async()=>{
  const m=fixture();await m.dirty();m.suspend();assert.equal(m.root.status(),'hidden');
  m.resume();assert.equal(m.root.status(),'unavailable');assert.equal(m.discoveries.length,1);
  await m.activate();assert.deepEqual(m.root.client.view(),{status:'refresh_required',notice:'draft_lost'});
});
test('disposed or wrong-generation capability cannot be installed',async()=>{
  const m=fixture(),a=m.root.discover();m.reply({generation:999});assert.equal(await a,false);
  const b=m.root.discover();m.root.dispose();m.reply();assert.equal(await b,false);
  assert.equal(m.root.status(),'hidden');assert.equal(await m.root.discover(),false);
});
