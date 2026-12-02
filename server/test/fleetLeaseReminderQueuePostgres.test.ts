import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import type {LeaseReminderSnapshot} from '../src/domain/fleetLeaseReminder.ts';
import {createFleetLeaseReminderQueue} from '../src/services/fleetLeaseReminderQueue.ts';
import {reserveFleetLeaseReminderReceipt} from '../src/services/fleetLeaseReminderReceipt.ts';
import {leasePgEnabled,withLeaseCandidatePg} from './fleetLeaseReminderPostgresHarness.ts';

const pgOnly={skip:!leasePgEnabled,timeout:30000};
const today="(clock_timestamp() at time zone 'Europe/Moscow')::date";
async function fixture(db:Db){
  const organizationId=randomUUID(),recipientId=randomUUID(),authorityEpoch=randomUUID(),
    grantRevision=randomUUID(),membershipId=randomUUID(),vehicleId=randomUUID();
  const dates=await db.one<{day:string;due:string}>(
    "select to_char("+today+",'YYYY-MM-DD') as day,to_char("+today+"+7,'YYYY-MM-DD') as due");
  assert.ok(dates);
  await db.query(`insert into fleet_lease_preference_grants
    (grant_revision,authority_epoch,organization_id,recipient_id,membership_id,approval_evidence_id,vehicle_manifest)
    values($1,$2,$3,$4,$5,'synthetic-approval','[]'::jsonb)`,
    [grantRevision,authorityEpoch,organizationId,recipientId,membershipId]);
  const revision=randomUUID();
  await db.query(`insert into fleet_lease_reminder_preferences
    (organization_id,recipient_id,authority_epoch,revision,enabled,lead_days)
    values($1,$2,$3,$4,true,array[7])`,[organizationId,recipientId,authorityEpoch,revision]);
  let allowed=true,sourceAllowed=true,finalAllowed=true,epoch=authorityEpoch;
  function view():LeaseReminderSnapshot{
    return {snapshot:{organizationId,authorityEpoch:epoch,coverage:'complete',asOf:dates!.day,
      revisions:[{organizationId,authorityEpoch:epoch,contractId:'contract-a',vehicleId,kind:'leasing',
        revision:1,state:'confirmed',endOn:dates!.due}]},
      policy:{organizationId,authorityEpoch:epoch,recipientId,revision,enabled:true,leadDays:[7]}};
  }
  function queue(database:Db=db,batchLimit=10){
    return createFleetLeaseReminderQueue(database,{
      source:{read:async()=>sourceAllowed?view():null},
      authority:{readLocked:async()=>sourceAllowed?view():null,
        reserve:reserveFleetLeaseReminderReceipt,stillCurrent:async()=>finalAllowed}
    },()=>allowed,{leaseSeconds:60,retrySeconds:30,batchLimit});
  }
  const row=()=>db.one<{state:string;attempts:number;claim_token:string|null;lease_until:string|null}>(
    'select state,attempts,claim_token::text,lease_until::text from fleet_lease_reminder_queue where grant_revision=$1',[grantRevision]);
  const counts=()=>db.one('select (select count(*)::int from fleet_lease_reminder_receipts) as receipts,(select count(*)::int from notifications) as inbox');
  const update=(sql:string)=>db.query('update fleet_lease_reminder_queue set '+sql+' where grant_revision=$1',[grantRevision]);
  return {queue,row,counts,update,grantRevision,recipientId,
    disable:()=>{allowed=false;},denySource:()=>{sourceAllowed=false;},
    permitSource:()=>{sourceAllowed=true;},denyFinal:()=>{finalAllowed=false;},
    changeEpoch:()=>{epoch=randomUUID();}};
}
function crashBeforeSettlement(db:Db):Db{
  // Fail exactly the settlement statement inside a real transaction;
  // delivery has already committed. This is not a network fault simulator.
  return {...db,tx:<T>(fn:(q:Queryable)=>Promise<T>)=>db.tx(q=>fn({
    ...q,query:<R>(sql:string,params?:unknown[])=>{
      if(sql.startsWith('update fleet_lease_reminder_queue set state='))throw Error('synthetic settlement failure');
      return q.query<R>(sql,params);
    }
  }))};
}
test('lease queue PG: concurrent admission and claims give exactly one committed delivery',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=await fixture(db),a=f.queue(),b=f.queue();
    const admitted=await Promise.all([a.admit(10),b.admit(10)]);
    assert.deepEqual(admitted.sort(),[0,1]);
    const results=await Promise.all([a.runOne(),b.runOne()]);
    assert.deepEqual(results.map(r=>r.status).sort(),['done','idle']);
    assert.deepEqual(await f.row(),{state:'done',attempts:1,claim_token:null,lease_until:null});
    assert.deepEqual(await f.counts(),{receipts:1,inbox:1});
    assert.equal(await a.admit(10),0);
    assert.equal((await b.runOne()).status,'idle');
  });
});
test('lease queue PG: skip a row locked by another transaction without claiming twice',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=await fixture(db),q=f.queue();assert.equal(await q.admit(1),1);
    let entered!:()=>void,release!:()=>void;
    const locked=new Promise<void>(r=>{entered=r;});
    const hold=new Promise<void>(r=>{release=r;});
    const transaction=db.tx(async t=>{
      await t.query('select grant_revision from fleet_lease_reminder_queue where grant_revision=$1 for update',[f.grantRevision]);
      entered();await hold;
    });
    try{
      await Promise.race([locked,transaction]);
      assert.equal((await q.runOne()).status,'idle');
      assert.deepEqual(await f.counts(),{receipts:0,inbox:0});
    }finally{release();await transaction;}
    assert.equal((await q.runOne()).status,'done');
    assert.deepEqual(await f.counts(),{receipts:1,inbox:1});
  });
});
test('lease queue PG: committed receipt survives settlement failure and expired claim recovery',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=await fixture(db),q=f.queue(crashBeforeSettlement(db));
    assert.equal(await q.admit(1),1);
    assert.equal((await q.runOne()).status,'unavailable');
    const before=await f.row();assert.equal(before?.state,'running');assert.equal(before?.attempts,1);
    assert.ok(before?.claim_token);
    assert.deepEqual(await f.counts(),{receipts:1,inbox:1});
    const restarted=f.queue();assert.equal((await restarted.runOne()).status,'idle');
    await f.update("lease_until=clock_timestamp()-interval '1 second'");
    assert.equal((await restarted.runOne()).status,'done');
    assert.deepEqual(await f.row(),{state:'done',attempts:2,claim_token:null,lease_until:null});
    assert.deepEqual(await f.counts(),{receipts:1,inbox:1});
  });
});
test('lease queue PG: final authorization loss rolls back receipt and inbox and defers',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=await fixture(db),q=f.queue();assert.equal(await q.admit(1),1);
    f.denyFinal();assert.equal((await q.runOne()).status,'deferred');
    assert.deepEqual(await f.counts(),{receipts:0,inbox:0});
    assert.deepEqual(await f.row(),{state:'pending',attempts:1,claim_token:null,lease_until:null});
    assert.equal((await q.runOne()).status,'idle');
  });
});
test('lease queue PG: expired final attempt becomes exhausted without another delivery',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=await fixture(db),q=f.queue();assert.equal(await q.admit(1),1);
    await db.query(`update fleet_lease_reminder_queue set state='running',attempts=128,
      claim_token=$1,lease_until=clock_timestamp()-interval '1 second' where grant_revision=$2`,
      [randomUUID(),f.grantRevision]);
    assert.equal((await q.runOne()).status,'idle');
    assert.deepEqual(await f.row(),{state:'exhausted',attempts:128,claim_token:null,lease_until:null});
    assert.deepEqual(await f.counts(),{receipts:0,inbox:0});
  });
});
test('lease queue PG: denied source at last eligible attempt cannot report done',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=await fixture(db),q=f.queue();assert.equal(await q.admit(1),1);
    await f.update('attempts=127');f.denySource();
    assert.equal((await q.runOne()).status,'exhausted');
    assert.deepEqual(await f.row(),{state:'exhausted',attempts:128,claim_token:null,lease_until:null});
    assert.deepEqual(await f.counts(),{receipts:0,inbox:0});
  });
});
test('lease queue PG: prior day remains untouched and mismatched epoch defers current day',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=await fixture(db),q=f.queue();assert.equal(await q.admit(1),1);
    await f.update('business_day=business_day-1');
    assert.equal((await q.runOne()).status,'idle');
    assert.deepEqual(await f.row(),{state:'pending',attempts:0,claim_token:null,lease_until:null});
    await f.update('business_day=business_day+1');
    f.changeEpoch();assert.equal((await q.runOne()).status,'deferred');
    assert.deepEqual(await f.counts(),{receipts:0,inbox:0});
  });
});
test('lease queue PG: revoked or disabled admission does not create a job',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=await fixture(db),q=f.queue();
    await db.query('update fleet_lease_reminder_preferences set enabled=false,lead_days=array[]::integer[] where recipient_id=$1',[f.recipientId]);
    assert.equal(await q.admit(1),0);
    await db.query('update fleet_lease_reminder_preferences set enabled=true,lead_days=array[7] where recipient_id=$1',[f.recipientId]);
    await db.query('update fleet_lease_preference_grants set revoked_at=clock_timestamp() where grant_revision=$1',[f.grantRevision]);
    assert.equal(await q.admit(1),0);assert.equal(await f.row(),null);
    f.disable();assert.equal((await q.runOne()).status,'disabled');
    assert.deepEqual(await f.counts(),{receipts:0,inbox:0});
  });
});
