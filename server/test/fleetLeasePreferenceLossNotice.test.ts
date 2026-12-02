import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeasePreferenceClient as Client,type LeasePreferenceClientContext} from '../../web/src/screens/fleetLeasePreferenceClient.ts';
import type {PreferenceGrant} from '../../web/src/screens/fleetLeaseReminderPreferenceEditor.ts';

const grant:PreferenceGrant={capability:'fleet_lease_reminder_owner',actorId:'10000000-0000-4000-8000-000000000001',
  sessionEpoch:'session-a',scopeEpoch:'scope-a',generation:1,canEdit:true};
const rev='10000000-0000-4000-8000-000000000002',intent='x'.repeat(48);
const off={value:{revision:null,enabled:false,leadDays:[]},intent};
function fixture(){
  let now=100,reads=0,writes=0,broken=false;
  let finish!:(v:unknown)=>void;
  const context:LeasePreferenceClientContext={grant:{...grant},foreground:true,online:true,transportEpoch:1};
  const client=new Client({context:()=>context,now:()=>now,
    read:async()=>{++reads;if(broken)throw Error('offline');return off;},
    save:()=>{++writes;return new Promise(resolve=>{finish=resolve;});}});
  const suspend=()=>{++context.transportEpoch;client.suspend();};
  async function dirty(){
    assert.equal(await client.reload(),true);
    assert.equal(client.edit({enabled:true,leadDays:[7]}),true);
  }
  return {client,context,dirty,suspend,advance:(n:number)=>{now+=n;},
    failRead:(v:boolean)=>{broken=v;},counts:()=>[reads,writes],
    finish:()=>finish({status:'saved',value:{revision:rev,enabled:true,leadDays:[7]}})};
}
test('expired changed draft warns without exposing draft or permitting save',async()=>{
  const m=fixture();await m.dirty();m.advance(30_000);
  assert.deepEqual(m.client.view(),{status:'refresh_required',notice:'draft_lost'});
  assert.equal(await m.client.save(true),false);
  m.failRead(true);assert.equal(await m.client.reload(),false);
  assert.deepEqual(m.client.view(),{status:'refresh_required',notice:'draft_lost'});
  m.failRead(false);assert.equal(await m.client.reload(),true);
  const v=m.client.view();assert.equal(v.status,'ready');
  if(v.status==='ready')assert.deepEqual(v.draft,{enabled:false,leadDays:[]});
  assert.deepEqual(m.counts(),[3,0]);
});
test('unchanged expired view does not falsely warn of a lost draft',async()=>{
  const m=fixture();await m.client.reload();m.advance(30_000);
  assert.deepEqual(m.client.view(),{status:'refresh_required'});
});
test('same-grant suspension preserves only a generic draft warning',async()=>{
  const m=fixture();await m.dirty();m.context.foreground=false;m.suspend();
  assert.deepEqual(m.client.view(),{status:'hidden'});
  m.context.foreground=true;m.suspend();
  assert.deepEqual(m.client.view(),{status:'refresh_required',notice:'draft_lost'});
  assert.equal(await m.client.save(true),false);
  assert.deepEqual(m.counts(),[1,0]);
});
test('suspended write stays single flight and late acknowledgement is not proof',async()=>{
  const m=fixture();await m.dirty();const p=m.client.save(true);
  m.context.online=false;m.suspend();assert.equal(m.client.view().status,'hidden');
  m.context.online=true;m.suspend();
  assert.equal(await m.client.reload(),false);assert.equal(await m.client.save(true),false);
  m.finish();assert.equal(await p,false);
  assert.deepEqual(m.client.view(),{status:'refresh_required',notice:'unconfirmed'});
  assert.equal(await m.client.reload(),true);assert.deepEqual(m.counts(),[2,1]);
});
test('different grant never sees the previous grant warning',async()=>{
  for(const change of [{sessionEpoch:'session-b'},{scopeEpoch:'scope-b'},{generation:2},{canEdit:false}]){
    const m=fixture();await m.dirty();m.suspend();m.context.grant={...grant,...change};
    assert.deepEqual(m.client.view(),{status:'unavailable'});
    m.context.grant={...grant};assert.deepEqual(m.client.view(),{status:'unavailable'});
  }
});
test('hard authority invalidation clears a suspended notice even for same-value grant',async()=>{
  const m=fixture();await m.dirty();m.suspend();m.client.invalidate();
  assert.deepEqual(m.client.view(),{status:'unavailable'});
  assert.equal(await m.client.save(true),false);assert.deepEqual(m.counts(),[1,0]);
});
