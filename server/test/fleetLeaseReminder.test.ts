import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {LeaseRevision} from '../src/domain/fleetLeaseDeadline.ts';
import {planFleetLeaseReminders as plan,type LeaseReminderSnapshot} from '../src/domain/fleetLeaseReminder.ts';
import {storeFleetLeaseReminder as store,type LeaseReminderAuthority} from '../src/services/fleetLeaseReminderInbox.ts';

const recipientId='10000000-0000-4000-8000-000000000001';
const row=(p:Partial<LeaseRevision>={}):LeaseRevision=>({
  organizationId:'org-a',authorityEpoch:'epoch-a',contractId:'contract-a',
  vehicleId:'vehicle-a',kind:'leasing',revision:1,state:'confirmed',endOn:'2026-12-08',...p
});
const evidence=(revisions:LeaseRevision[]=[row()]):LeaseReminderSnapshot=>({
  snapshot:{organizationId:'org-a',authorityEpoch:'epoch-a',coverage:'complete',
    asOf:'2026-12-01',revisions},
  policy:{organizationId:'org-a',authorityEpoch:'epoch-a',recipientId,
    revision:'pref-1',enabled:true,leadDays:[7,0]}
});
const candidate=()=>plan(evidence()).candidates[0]!;
test('only exact opted-in days, including same-day due date',()=>{
  const result=plan(evidence([row(),row({contractId:'today',endOn:'2026-12-01'}),
    row({contractId:'six',endOn:'2026-12-07'}),row({contractId:'past',endOn:'2026-11-30'})]));
  assert.equal(result.status,'complete');
  assert.deepEqual(result.candidates.map(c=>[c.contractId,c.leadDays]),[['today',0],['contract-a',7]]);
});
test('renewal, unknown date or ended contract suppresses old reminder',()=>{
  for(const revision of [row({revision:2,endOn:'2027-01-08'}),row({revision:2,endOn:null}),
    row({revision:2,state:'ended'}),row({revision:2,state:'unconfirmed'})]){
    assert.deepEqual(plan(evidence([row(),revision])),{status:'complete',candidates:[]});
  }
});
test('disabled and empty selection send nothing; malformed or partial unavailable',()=>{
  const e=evidence();
  assert.equal(plan({...e,policy:{...e.policy,enabled:false}}).candidates.length,0);
  assert.equal(plan({...e,policy:{...e.policy,leadDays:[]}}).candidates.length,0);
  for(const leadDays of [[7,7],[-1],[367],[1.5]]){
    assert.equal(plan({...e,policy:{...e.policy,leadDays}}).status,'unavailable');
  }
  assert.equal(plan({...e,snapshot:{...e.snapshot,coverage:'partial'}}).status,'unavailable');
  assert.equal(plan({...e,policy:{...e.policy,authorityEpoch:'old'}}).status,'unavailable');
});
test('receipt does not reset on policy edits or epoch rotation; revisions and recipients distinct',()=>{
  const e=evidence(),key=candidate().receiptKey;
  assert.equal(plan({...e,policy:{...e.policy,revision:'pref-2'}}).candidates[0]!.receiptKey,key);
  const rotated={snapshot:{...e.snapshot,authorityEpoch:'epoch-b',revisions:[row({authorityEpoch:'epoch-b'})]},
    policy:{...e.policy,authorityEpoch:'epoch-b'}};
  assert.equal(plan(rotated).candidates[0]!.receiptKey,key);
  assert.notEqual(plan(evidence([row({revision:2})])).candidates[0]!.receiptKey,key);
  assert.notEqual(plan({...e,policy:{...e.policy,recipientId:'another'}}).candidates[0]!.receiptKey,key);
});
function mock(e:LeaseReminderSnapshot|null,opts:{duplicate?:boolean;fail?:boolean}={}){
  const events:string[]=[],params:unknown[][]=[];
  let committed=false;
  const q={query:async(sql:string,p:unknown[])=>{
    assert.match(sql,/insert into notifications/);events.push('inbox');params.push(p);
    if(opts.fail)throw new Error('inbox failed');return [];
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(x:Queryable)=>Promise<unknown>)=>{
    events.push('begin');
    try{const result=await fn(q);committed=true;events.push('commit');return result;}
    catch(err){events.push('rollback');throw err;}
  }} as unknown as Db;
  const authority:LeaseReminderAuthority={
    readLocked:async(tx,scope)=>{assert.equal(tx,q);assert.equal(scope.recipientId,recipientId);
      events.push('locked-read');return e;},
    reserve:async(tx,c)=>{assert.equal(tx,q);assert.equal(c.receiptKey,candidate().receiptKey);
      events.push('receipt');return opts.duplicate?'duplicate':'claimed';}
  };
  return {db,authority,events,params,committed:()=>committed};
}
test('inbox and receipt share transaction and notification is generic',async()=>{
  const m=mock(evidence());
  assert.equal(await store(m.db,candidate(),m.authority),'stored');
  assert.deepEqual(m.events,['begin','locked-read','receipt','inbox','commit']);
  assert.equal(m.params[0]![0],recipientId);
  assert.deepEqual(m.params[0]![4],{});
  assert.doesNotMatch(JSON.stringify(m.params),/contract-a|vehicle-a|2026-12-08/);
});
test('stale revision, changed consent, epoch, date or missing authority cannot reserve',async()=>{
  const e=evidence();
  for(const v of [evidence([row({revision:2})]),{...e,policy:{...e.policy,revision:'pref-2'}},
    {...e,policy:{...e.policy,enabled:false}},
    {...e,snapshot:{...e.snapshot,asOf:'2026-12-02'}},
    {snapshot:{...e.snapshot,authorityEpoch:'epoch-b',revisions:[row({authorityEpoch:'epoch-b'})]},
      policy:{...e.policy,authorityEpoch:'epoch-b'}},null]){
    const m=mock(v);
    assert.equal(await store(m.db,candidate(),m.authority),v?'stale':'unavailable');
    assert.ok(!m.events.includes('receipt'));
  }
});
test('duplicate suppresses inbox and failed write rolls back transaction',async()=>{
  const d=mock(evidence(),{duplicate:true});
  assert.equal(await store(d.db,candidate(),d.authority),'duplicate');
  assert.ok(!d.events.includes('inbox'));
  const f=mock(evidence(),{fail:true});
  assert.equal(await store(f.db,candidate(),f.authority),'unavailable');
  assert.deepEqual(f.events,['begin','locked-read','receipt','inbox','rollback']);
  assert.equal(f.committed(),false);
});
