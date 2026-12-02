import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {planFleetLeaseReminders,type LeaseReminderSnapshot} from '../src/domain/fleetLeaseReminder.ts';
import {storeFleetLeaseReminderBatch as run,type LeaseReminderBatchScope} from '../src/services/fleetLeaseReminderBatch.ts';
import {withFleetLeaseReminderReceipts} from '../src/services/fleetLeaseReminderReceipt.ts';

const recipientId='10000000-0000-4000-8000-000000000001';
const scope:LeaseReminderBatchScope={organizationId:'org-a',recipientId};
const snapshot:LeaseReminderSnapshot={
  snapshot:{organizationId:'org-a',authorityEpoch:'epoch-a',coverage:'complete',asOf:'2026-12-01',
    revisions:Array.from({length:3},(_,i)=>({organizationId:'org-a',authorityEpoch:'epoch-a',
      contractId:'contract-'+i,vehicleId:'vehicle-'+i,kind:'leasing',revision:1,state:'confirmed',endOn:'2026-12-08'}))},
  policy:{organizationId:'org-a',authorityEpoch:'epoch-a',recipientId,revision:'pref-a',enabled:true,leadDays:[7]}
};
function fixture(){
  let evidence:LeaseReminderSnapshot|null=snapshot,locked:LeaseReminderSnapshot|null=snapshot;
  let today='2026-12-01',enabled=true,failed=false,invalidLookup=false,stopAfter=false;
  const receipts=new Set<string>(),events:string[]=[];
  let inbox=0;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const draft=new Set(receipts);let staged=0;
    const q={one:async()=>({day:today}),query:async(sql:string,p:unknown[]=[])=>{
      if(sql.startsWith('set '))return [];
      if(sql.startsWith('select receipt_key')){
        events.push('lookup');
        return invalidLookup?[{receipt_key:'unrelated'}]:(p[0] as string[]).filter(k=>draft.has(k)).map(receipt_key=>({receipt_key}));
      }
      if(sql.includes('insert into fleet_lease_reminder_receipts')){
        const key=String(p[0]);if(draft.has(key))return [];
        draft.add(key);return [{receipt_key:key}];
      }
      if(sql.includes('insert into notifications')){
        if(failed)throw Error('inbox unavailable');
        assert.equal(p[0],recipientId);
        assert.deepEqual(p[4],{});staged++;return [];
      }
      throw Error('unexpected query');
    }} as unknown as Queryable;
    const output=await fn(q);
    receipts.clear();for(const key of draft)receipts.add(key);
    inbox+=staged;if(staged&&stopAfter)enabled=false;
    return output;
  }} as unknown as Db;
  const deps={
    source:{read:async(_q:Queryable,s:LeaseReminderBatchScope)=>{assert.deepEqual(s,scope);events.push('read');return evidence;}},
    authority:withFleetLeaseReminderReceipts({readLocked:async()=>{events.push('locked');return locked;}}),
    enabled:()=>enabled
  };
  return {db,deps,receipts,events,inbox:()=>inbox,
    evidence:(x:LeaseReminderSnapshot|null)=>{evidence=x;},
    locked:(x:LeaseReminderSnapshot|null)=>{locked=x;},
    changeDay:()=>{today='2026-12-02';},
    disable:()=>{enabled=false;},fail:()=>{failed=true;},
    corruptLookup:()=>{invalidLookup=true;},stopAfterOne:()=>{stopAfter=true;}};
}
const batch=(m:ReturnType<typeof fixture>,limit=2)=>run(m.db,scope,m.deps,limit);
test('bounded batch skips stored receipts on restart and drains remaining rows',async()=>{
  const m=fixture();
  assert.deepEqual(await batch(m),{status:'partial',examined:2,stored:2,duplicate:0,stale:0,unavailable:0,more:true});
  assert.deepEqual(await batch(m),{status:'complete',examined:1,stored:1,duplicate:0,stale:0,unavailable:0,more:false});
  assert.equal((await batch(m)).examined,0);
  assert.equal(m.inbox(),3);assert.equal(m.receipts.size,3);
});
test('existing receipt cannot starve the next eligible contract',async()=>{
  const m=fixture();m.receipts.add(planFleetLeaseReminders(snapshot).candidates[0]!.receiptKey);
  const out=await batch(m,1);
  assert.equal(out.stored,1);assert.equal(out.more,true);
  assert.equal(m.inbox(),1);
});
test('wrong recipient, partial snapshot or noncurrent business day deny entire read',async()=>{
  for(const change of [
    (m:ReturnType<typeof fixture>)=>m.evidence({...snapshot,policy:{...snapshot.policy,recipientId:'other'}}),
    (m:ReturnType<typeof fixture>)=>m.evidence({...snapshot,snapshot:{...snapshot.snapshot,coverage:'partial'}}),
    (m:ReturnType<typeof fixture>)=>m.changeDay(),
    (m:ReturnType<typeof fixture>)=>m.corruptLookup()
  ]){
    const m=fixture();change(m);assert.equal((await batch(m)).status,'unavailable');
    assert.equal(m.inbox(),0);assert.ok(!m.events.includes('locked'));
  }
});
test('locked revision change suppresses stale planned candidates',async()=>{
  const m=fixture();m.locked({...snapshot,snapshot:{...snapshot.snapshot,revisions:snapshot.snapshot.revisions.map(r=>({...r,revision:2,endOn:'2026-12-31'}))}});
  const out=await batch(m,3);assert.equal(out.status,'partial');assert.equal(out.stale,3);
  assert.equal(m.receipts.size,0);
});
test('inbox failure rolls back marker and stops further writes',async()=>{
  const m=fixture();m.fail();const out=await batch(m,3);
  assert.equal(out.status,'partial');assert.equal(out.examined,1);assert.equal(out.unavailable,1);assert.equal(out.more,true);
  assert.equal(m.receipts.size,0);assert.equal(m.inbox(),0);
});
test('disable between candidates stops work without undoing completed insert',async()=>{
  const m=fixture();m.stopAfterOne();const out=await batch(m,3);
  assert.equal(out.status,'partial');assert.equal(out.stored,1);assert.equal(out.more,true);
  assert.equal(m.inbox(),1);
});
test('disabled worker or invalid limit never reads source',async()=>{
  const m=fixture();m.disable();assert.equal((await batch(m)).status,'disabled');
  assert.equal((await batch(m,101)).status,'unavailable');assert.deepEqual(m.events,[]);
});
