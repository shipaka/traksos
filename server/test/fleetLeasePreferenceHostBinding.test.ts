import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeasePreferenceClient as Client,type LeasePreferenceClientContext} from '../../web/src/screens/fleetLeasePreferenceClient.ts';
import type {PreferenceEdit,PreferenceGrant} from '../../web/src/screens/fleetLeaseReminderPreferenceEditor.ts';

const grant:PreferenceGrant={capability:'fleet_lease_reminder_owner',actorId:'10000000-0000-4000-8000-000000000001',
  sessionEpoch:'session-a',scopeEpoch:'scope-a',generation:1,canEdit:true};
const rev='10000000-0000-4000-8000-000000000002',intent='x'.repeat(48);
function fixture(){
  let now=100,reads=0;
  const context:LeasePreferenceClientContext={grant:{...grant},foreground:true,online:true,transportEpoch:1};
  const commands:PreferenceEdit[]=[];
  const client=new Client({context:()=>context,now:()=>now,
    read:async()=>{++reads;return {value:{revision:null,enabled:false,leadDays:[]},intent};},
    save:async body=>{commands.push(body);return {status:'saved',value:{revision:rev,enabled:body.enabled,leadDays:body.leadDays}};}});
  async function ready(){
    assert.equal(await client.bindPanel().reload(),true);
    assert.equal(client.bindPanel().edit({enabled:true,leadDays:[7]}),true);
  }
  return {client,context,commands,ready,reads:()=>reads,advance:(n:number)=>{now+=n;}};
}
test('panel mount binding alone does not dispatch transport',()=>{
  const m=fixture(),b=m.client.bindPanel();
  assert.equal(b.view.status,'unavailable');assert.equal(m.reads(),0);assert.equal(m.commands.length,0);
});
test('explicit reload binding is single use after completion',async()=>{
  const m=fixture(),b=m.client.bindPanel();
  assert.equal(await b.reload(),true);assert.equal(await b.reload(),false);assert.equal(m.reads(),1);
});
test('stale callback cannot confirm a later edited draft',async()=>{
  const m=fixture();await m.ready();const old=m.client.bindPanel();
  assert.equal(old.edit({enabled:true,leadDays:[30]}),true);
  assert.equal(await old.save(),false);assert.equal(old.edit({enabled:false,leadDays:[]}),false);
  assert.equal(m.commands.length,0);
  const latest=m.client.bindPanel();assert.equal(await latest.save(),true);
  assert.deepEqual(m.commands[0]?.leadDays,[30]);assert.equal(await latest.save(),false);
});
test('scope change resets panel generation and denies old actions',async()=>{
  const m=fixture();await m.ready();const old=m.client.bindPanel();
  m.context.grant={...grant,scopeEpoch:'scope-b',generation:2};
  const next=m.client.bindPanel();assert.notEqual(next.scopeVersion,old.scopeVersion);
  assert.equal(await old.save(),false);assert.equal(old.edit({enabled:false,leadDays:[]}),false);
  assert.equal(await next.reload(),true);assert.equal(m.commands.length,0);
});
test('freshness expires even if the presentation has not rerendered',async()=>{
  const m=fixture();await m.ready();const old=m.client.bindPanel();m.advance(30_000);
  assert.equal(await old.save(),false);assert.equal(old.edit({enabled:false,leadDays:[]}),false);
  const next=m.client.bindPanel();assert.equal(next.view.status,'refresh_required');
  assert.equal(await next.reload(),true);assert.equal(m.commands.length,0);
});
test('same-value authority invalidation invalidates captured actions',async()=>{
  const m=fixture();await m.ready();const old=m.client.bindPanel();
  m.client.invalidate();const next=m.client.bindPanel();
  assert.notEqual(old.scopeVersion,next.scopeVersion);assert.equal(await old.save(),false);
  assert.equal(await next.reload(),true);assert.equal(m.commands.length,0);
});
