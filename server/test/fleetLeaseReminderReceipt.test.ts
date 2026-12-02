import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {planFleetLeaseReminders as plan,type LeaseReminderSnapshot} from '../src/domain/fleetLeaseReminder.ts';
import {reserveFleetLeaseReminderReceipt as reserve,withFleetLeaseReminderReceipts as compose} from '../src/services/fleetLeaseReminderReceipt.ts';
import {storeFleetLeaseReminder as store} from '../src/services/fleetLeaseReminderInbox.ts';

const recipientId='10000000-0000-4000-8000-000000000001';
const evidence:LeaseReminderSnapshot={
  snapshot:{organizationId:'org-a',authorityEpoch:'epoch-a',coverage:'complete',
    asOf:'2026-12-01',revisions:[{organizationId:'org-a',authorityEpoch:'epoch-a',
      contractId:'contract-a',vehicleId:'vehicle-a',kind:'leasing',revision:1,
      state:'confirmed',endOn:'2026-12-08'}]},
  policy:{organizationId:'org-a',authorityEpoch:'epoch-a',recipientId,
    revision:'pref-1',enabled:true,leadDays:[7]}
};
const candidate=()=>plan(evidence).candidates[0]!;
function mockQuery(rows:unknown){
  const calls:{sql:string;params:unknown[]}[]=[];
  const q={query:async(sql:string,params:unknown[])=>{calls.push({sql,params});return rows;}} as unknown as Queryable;
  return {q,calls};
}
test('exact canonical digest is the only bound receipt value',async()=>{
  const c=candidate(),m=mockQuery([{receipt_key:c.receiptKey}]);
  assert.equal(await reserve(m.q,c),'claimed');
  assert.equal(m.calls.length,1);
  assert.match(m.calls[0]!.sql,/on conflict\(receipt_key\) do nothing returning receipt_key/);
  assert.deepEqual(m.calls[0]!.params,[c.receiptKey]);
});
test('existing receipt suppresses another reservation',async()=>{
  assert.equal(await reserve(mockQuery([]).q,candidate()),'duplicate');
});
test('tampered identity or invalid date cannot reach SQL',async()=>{
  const c=candidate(),m=mockQuery([]);
  for(const changed of [{receiptKey:'0'.repeat(64)},{contractId:'other'},
    {recipientId:'not-uuid'},{leadDays:6},{onDay:'2026-02-30'},
    {revision:0},{policyRevision:''},{kind:'other'}]){
    await assert.rejects(reserve(m.q,{...c,...changed} as typeof c),/Invalid lease reminder receipt/);
  }
  assert.equal(m.calls.length,0);
});
test('unexpected returned key or multiple rows abort instead of claiming',async()=>{
  const c=candidate();
  for(const rows of [[{receipt_key:'wrong'}],[{receipt_key:c.receiptKey},{receipt_key:c.receiptKey}],null]){
    await assert.rejects(reserve(mockQuery(rows).q,c),/Invalid receipt reservation result/);
  }
});
function transactionMock(fail=false){
  const committed=new Set<string>(),events:string[]=[];
  let inbox=0;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const pending=new Set(committed);let staged=0;
    const q={query:async(sql:string,params:unknown[])=>{
      if(sql.includes('fleet_lease_reminder_receipts')){
        events.push('reserve');const key=String(params[0]);
        if(pending.has(key))return [];
        pending.add(key);return [{receipt_key:key}];
      }
      if(sql.includes('insert into notifications')){
        events.push('inbox');if(fail)throw new Error('inbox failure');staged++;return [];
      }
      throw new Error('unexpected SQL');
    }} as unknown as Queryable;
    const result=await fn(q);
    for(const key of pending)committed.add(key);
    inbox+=staged;
    return result;
  }} as unknown as Db;
  const authority=compose({readLocked:async()=>{events.push('locked-read');return evidence;}});
  return {db,authority,events,committed,inbox:()=>inbox};
}
test('composed provider suppresses sequential duplicate and uses existing inbox',async()=>{
  const m=transactionMock(),c=candidate();
  assert.equal(await store(m.db,c,m.authority),'stored');
  assert.equal(await store(m.db,c,m.authority),'duplicate');
  assert.deepEqual(m.events,['locked-read','reserve','inbox','locked-read','reserve']);
  assert.equal(m.inbox(),1);
  assert.equal(m.committed.size,1);
});
test('simulated rollback after failed inbox leaves no committed receipt',async()=>{
  const m=transactionMock(true);
  assert.equal(await store(m.db,candidate(),m.authority),'unavailable');
  assert.equal(m.committed.size,0);
  assert.equal(m.inbox(),0);
});
test('missing independent live authority cannot reserve',async()=>{
  const m=transactionMock();
  assert.equal(await store(m.db,candidate(),compose({readLocked:async()=>null})),'unavailable');
  assert.equal(m.events.length,0);
});
