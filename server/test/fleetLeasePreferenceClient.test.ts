import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeasePreferenceClient as Client,type LeasePreferenceClientContext} from '../../web/src/screens/fleetLeasePreferenceClient.ts';
import type {PreferenceEdit,PreferenceGrant} from '../../web/src/screens/fleetLeaseReminderPreferenceEditor.ts';

const grant:PreferenceGrant={capability:'fleet_lease_reminder_owner',actorId:'10000000-0000-4000-8000-000000000001',
  sessionEpoch:'session-a',scopeEpoch:'scope-a',generation:1,canEdit:true};
const rev='10000000-0000-4000-8000-000000000002',intent='x'.repeat(48);
const off={value:{revision:null,enabled:false,leadDays:[]},intent};
const saved={status:'saved',value:{revision:rev,enabled:true,leadDays:[7]}};
function deferred(){
  let resolve!:(v:unknown)=>void,reject!:(e:unknown)=>void;
  const promise=new Promise<unknown>((a,b)=>{resolve=a;reject=b;});
  return {promise,resolve,reject};
}
function fixture(){
  let now=100;
  const context:LeasePreferenceClientContext={grant:{...grant},foreground:true,online:true,transportEpoch:1};
  const reads:ReturnType<typeof deferred>[]=[],writes:ReturnType<typeof deferred>[]=[],commands:PreferenceEdit[]=[];
  const client=new Client({context:()=>context,now:()=>now,
    read:()=>{const d=deferred();reads.push(d);return d.promise;},
    save:body=>{commands.push(body);const d=deferred();writes.push(d);return d.promise;}});
  async function ready(){
    const load=client.reload();reads.at(-1)!.resolve(off);assert.equal(await load,true);
    assert.equal(client.edit({enabled:true,leadDays:[7]}),true);
  }
  return {client,context,reads,writes,commands,ready,advance:(n:number)=>{now+=n;}};
}
test('explicit reload and confirmation; no second transport during a pending save',async()=>{
  const m=fixture();assert.equal(m.client.view().status,'unavailable');
  assert.equal(m.reads.length,0);await m.ready();assert.equal(await m.client.save(false),false);
  const a=m.client.save(true);assert.equal(m.client.view().status,'saving');
  assert.equal(await m.client.save(true),false);assert.equal(await m.client.reload(),false);
  assert.deepEqual(m.commands,[{intent,expectedRevision:null,enabled:true,leadDays:[7]}]);
  m.writes[0]!.resolve(saved);assert.equal(await a,true);
  assert.deepEqual(m.client.view(),{status:'refresh_required',notice:'saved'});
  assert.equal(m.reads.length,1);assert.equal(await m.client.save(true),false);
});
test('network failure is ambiguous and requires a separate explicit read',async()=>{
  const m=fixture();await m.ready();const p=m.client.save(true);
  m.writes[0]!.reject(Error('lost response'));assert.equal(await p,false);
  assert.deepEqual(m.client.view(),{status:'refresh_required',notice:'unconfirmed'});
  assert.equal(await m.client.save(true),false);assert.equal(m.commands.length,1);
  const r=m.client.reload();m.reads[1]!.resolve({value:saved.value,intent});assert.equal(await r,true);
  assert.equal(m.commands.length,1);
});
test('late read after account or scope change cannot populate new view',async()=>{
  const m=fixture(),p=m.client.reload();
  m.context.grant={...grant,scopeEpoch:'scope-b',generation:2};m.client.invalidate();
  assert.equal(await m.client.reload(),false);
  m.reads[0]!.resolve(off);assert.equal(await p,false);
  assert.equal(m.client.view().status,'unavailable');
  const r=m.client.reload();m.reads[1]!.resolve(off);assert.equal(await r,true);
});
test('background then foreground does not release a pending write or trust its ACK',async()=>{
  const m=fixture();await m.ready();const p=m.client.save(true);
  m.context.foreground=false;m.client.invalidate();assert.equal(m.client.view().status,'hidden');
  m.context.foreground=true;m.client.invalidate();
  assert.equal(await m.client.reload(),false);assert.equal(await m.client.save(true),false);
  m.writes[0]!.resolve(saved);assert.equal(await p,false);
  assert.equal(m.client.view().status,'unavailable');assert.equal(m.commands.length,1);
});
test('transport epoch, expiration and read-only grant deny edits',async()=>{
  const m=fixture();await m.ready();m.advance(30_000);
  assert.equal(m.client.view().status,'refresh_required');assert.equal(await m.client.save(true),false);
  m.context.transportEpoch++;assert.equal(m.client.view().status,'unavailable');
  m.context.grant={...grant,canEdit:false};const r=m.client.reload();m.reads[1]!.resolve(off);await r;
  assert.equal(m.client.edit({enabled:true,leadDays:[7]}),false);
  assert.equal(await m.client.save(true),false);assert.equal(m.commands.length,0);
});
test('observer detachment does not release the root-owned pending operation',async()=>{
  const m=fixture();let calls=0;const remove=m.client.subscribe(()=>calls++);
  await m.ready();const p=m.client.save(true);remove();const previous=calls;
  assert.equal(await m.client.reload(),false);m.writes[0]!.resolve(saved);await p;
  assert.equal(calls,previous);
  assert.deepEqual(m.client.view(),{status:'refresh_required',notice:'saved'});
});
test('dispose suppresses late response and subsequent transport',async()=>{
  const m=fixture();const p=m.client.reload();m.client.dispose();m.reads[0]!.resolve(off);
  assert.equal(await p,false);assert.equal(m.client.view().status,'hidden');
  assert.equal(await m.client.reload(),false);assert.equal(m.reads.length,1);
});
