import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeaseReminderQueue} from '../src/services/fleetLeaseReminderQueue.ts';
import type {LeaseReminderSnapshot} from '../src/domain/fleetLeaseReminder.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),recipientId=id(2),authorityEpoch=id(3),grantRevision=id(4),vehicleId=id(5);
const today='2026-12-02';
function fixture(){
  let enabled=true,day=today,admitted=false,state='pending',attempts=0,token='',expired=false,ready=true,
    sourceAllowed=true,failFinal=false,loseAfterInsert=false,crashSettlement=false,scopeEpoch=authorityEpoch;
  let receipts=new Set<string>(),notifications=0;
  const events:string[]=[];
  const row=()=>({business_day:today,grant_revision:grantRevision,organization_id:organizationId,
    recipient_id:recipientId,authority_epoch:authorityEpoch,claim_token:token,attempts});
  const valid=(p:unknown[])=>state==='running'&&!expired&&day===today&&
    p[0]===today&&p[1]===grantRevision&&p[2]===organizationId&&p[3]===recipientId&&
    p[4]===authorityEpoch&&p[5]===token&&p[6]===attempts;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const draft=new Set(receipts);let inbox=notifications,readonly=false;
    const q={one:async()=>({day}),query:async(sql:string,p:unknown[]=[])=>{
      const s=sql.trim();
      if(s.includes('repeatable read read only')){readonly=true;return [];}
      if(s.startsWith('set local'))return [];
      if(readonly)assert.doesNotMatch(s,/for update|^insert|^update/i);
      if(s.startsWith('with t as materialized')){
        events.push('admit');assert.match(s,/p.enabled=true/);assert.match(s,/p.authority_epoch=g.authority_epoch::text/);
        if(admitted)return [];admitted=true;return [{grant_revision:grantRevision}];
      }
      if(s.startsWith('with expired')){
        if(admitted&&day===today&&state==='running'&&expired&&attempts===128){state='exhausted';token='';}
        return [];
      }
      if(s.startsWith('with next')){
        events.push('claim');assert.match(s,/for update skip locked/);
        if(!admitted||day!==today||attempts>=128||!(state==='pending'&&ready||state==='running'&&expired))return [];
        state='running';attempts++;token=String(p[0]);expired=false;return [row()];
      }
      if(s.startsWith('select claim_token')){
        events.push(s.endsWith('for update')?'fence-lock':'fence-read');
        return valid(p)?[{claim_token:token}]:[];
      }
      if(s.startsWith('select receipt_key'))return Array.from(draft).filter(k=>(p[0] as string[]).includes(k)).map(receipt_key=>({receipt_key}));
      if(s==='mock reserve receipt'){draft.add(String(p[0]));return [];}
      if(s.startsWith('insert into notifications')){
        inbox++;events.push('inbox');if(loseAfterInsert)expired=true;return [];
      }
      if(s.startsWith('update fleet_lease_reminder_queue set state=')){
        if(crashSettlement)throw Error('simulated unavailable settlement');
        if(!valid(p))return [];
        state=String(p[7]);token='';ready=false;return [{grant_revision:grantRevision}];
      }
      throw Error('unexpected query: '+s);
    }} as unknown as Queryable;
    const result=await fn(q);receipts=draft;notifications=inbox;return result;
  }} as unknown as Db;
  const view=():LeaseReminderSnapshot=>({
    snapshot:{organizationId,authorityEpoch:scopeEpoch,coverage:'complete',asOf:day,
      revisions:[{organizationId,authorityEpoch:scopeEpoch,contractId:'contract-a',vehicleId,kind:'leasing',
        revision:1,state:'confirmed',endOn:'2026-12-09'}]},
    policy:{organizationId,authorityEpoch:scopeEpoch,recipientId,revision:id(6),enabled:true,leadDays:[7]}
  });
  const create=()=>createFleetLeaseReminderQueue(db,{
    source:{read:async()=>sourceAllowed?view():null},
    authority:{
      readLocked:async()=>{events.push('canonical');return sourceAllowed?view():null;},
      reserve:async(q,c)=>{
        events.push('reserve');
        // Mock receipt reservation in the same transaction through a fixture
        // hook below, not the queue token as deduplication key.
        const rows=await q.query<{receipt_key:string}>('select receipt_key from fleet_lease_reminder_receipts where receipt_key=any($1::text[])',[[c.receiptKey]]);
        if(rows.length)return 'duplicate';
        // Fixture's inbox write is the observable effect; reservation uses the
        // query wrapper supplied below in this mock.
        await q.query('mock reserve receipt',[c.receiptKey]);return 'claimed';
      },
      stillCurrent:async()=>!failFinal
    }
  },()=>enabled,{leaseSeconds:60,retrySeconds:60,batchLimit:10});
  return {create,events,counts:()=>[receipts.size,notifications],state:()=>state,attempts:()=>attempts,
    disable:()=>{enabled=false;},denySource:()=>{sourceAllowed=false;},allowSource:()=>{sourceAllowed=true;},
    expire:()=>{expired=true;},ready:()=>{ready=true;},tomorrow:()=>{day='2026-12-03';},
    changeEpoch:()=>{scopeEpoch=id(9);},failFinal:()=>{failFinal=true;},
    loseAfterInsert:()=>{loseAfterInsert=true;},crashSettlement:()=>{crashSettlement=true;},recover:()=>{crashSettlement=false;},
    maxAttempt:()=>{attempts=127;}};
}
test('admission is bounded, deduplicated and disabled by live gate',async()=>{
  const m=fixture(),q=m.create();
  assert.equal(await q.admit(0),null);assert.equal(await q.admit(1001),null);
  assert.equal(await q.admit(10),1);assert.equal(await q.admit(10),0);
  m.disable();assert.equal(await q.admit(10),0);assert.equal((await q.runOne()).status,'disabled');
});
test('successful work locks canonical scope before queue and settles once',async()=>{
  const m=fixture(),q=m.create();await q.admit(10);
  const r=await q.runOne();assert.equal(r.status,'done');assert.equal(r.batch?.stored,1);
  assert.ok(m.events.indexOf('canonical')<m.events.indexOf('fence-lock'));
  assert.ok(m.events.indexOf('fence-lock')<m.events.indexOf('reserve'));
  assert.deepEqual(m.counts(),[1,1]);assert.equal((await q.runOne()).status,'idle');
});
test('crash after delivery retains receipt, expired claim can be recovered without duplicate',async()=>{
  const m=fixture(),q=m.create();await q.admit(1);m.crashSettlement();
  assert.equal((await q.runOne()).status,'unavailable');assert.deepEqual(m.counts(),[1,1]);
  const restarted=m.create();m.recover();assert.equal((await restarted.runOne()).status,'idle');
  m.expire();assert.equal((await restarted.runOne()).status,'done');
  assert.equal(m.attempts(),2);assert.deepEqual(m.counts(),[1,1]);
});
test('expired lease after insertion rolls back receipt and notification',async()=>{
  const m=fixture(),q=m.create();await q.admit(1);m.loseAfterInsert();
  assert.equal((await q.runOne()).status,'lost');assert.deepEqual(m.counts(),[0,0]);
});
test('independent source denial defers with backoff and eventually exhausts',async()=>{
  const m=fixture(),q=m.create();await q.admit(1);m.denySource();
  assert.equal((await q.runOne()).status,'deferred');assert.equal((await q.runOne()).status,'idle');
  m.ready();m.maxAttempt();assert.equal((await q.runOne()).status,'exhausted');
  assert.deepEqual(m.counts(),[0,0]);
});
test('prior business day is never caught up and changed epoch denies work',async()=>{
  const a=fixture(),q=a.create();await q.admit(1);a.tomorrow();
  assert.equal((await q.runOne()).status,'idle');assert.deepEqual(a.counts(),[0,0]);
  const b=fixture(),n=b.create();await n.admit(1);b.changeEpoch();
  assert.equal((await n.runOne()).status,'deferred');assert.deepEqual(b.counts(),[0,0]);
});
test('independent final authority denial rolls back delivery and defers job',async()=>{
  const m=fixture(),q=m.create();await q.admit(1);m.failFinal();
  assert.equal((await q.runOne()).status,'deferred');assert.deepEqual(m.counts(),[0,0]);
});
