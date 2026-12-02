import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Db} from '../src/db/index.ts';
import {leasePgEnabled,withLeaseCandidatePg} from './fleetLeaseReminderPostgresHarness.ts';
import {planFleetLeaseReminders,type LeaseReminderSnapshot} from '../src/domain/fleetLeaseReminder.ts';
import {storeFleetLeaseReminder,type LeaseReminderAuthority} from '../src/services/fleetLeaseReminderInbox.ts';
import {reserveFleetLeaseReminderReceipt} from '../src/services/fleetLeaseReminderReceipt.ts';

const pgOnly={skip:!leasePgEnabled,timeout:30000};
function fixture(){
  const recipientId=randomUUID();
  const evidence:LeaseReminderSnapshot={
    snapshot:{organizationId:'synthetic-org',authorityEpoch:'epoch-a',coverage:'complete',
      asOf:'2026-12-01',revisions:[{organizationId:'synthetic-org',authorityEpoch:'epoch-a',
        contractId:'synthetic-contract',vehicleId:'synthetic-vehicle',kind:'leasing',revision:1,
        state:'confirmed',endOn:'2026-12-08'}]},
    policy:{organizationId:'synthetic-org',authorityEpoch:'epoch-a',recipientId,
      revision:'pref-1',enabled:true,leadDays:[7]}
  };
  const plan=planFleetLeaseReminders(evidence);
  assert.equal(plan.status,'complete');assert.equal(plan.candidates.length,1);
  // Deliberately synthetic authority for storage isolation tests only.
  const authority:LeaseReminderAuthority={readLocked:async()=>evidence,
    reserve:reserveFleetLeaseReminderReceipt,stillCurrent:async()=>true};
  return {candidate:plan.candidates[0],authority,recipientId,evidence};
}
async function counts(db:Db){
  return db.one('select (select count(*)::int from fleet_lease_reminder_receipts) as receipts,(select count(*)::int from notifications) as inbox');
}
test('lease PG: concurrent identical reminder storage has one receipt and one inbox row',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=fixture();
    const results=await Promise.all(Array.from({length:4},()=>storeFleetLeaseReminder(db,f.candidate,f.authority)));
    assert.deepEqual(results.sort(),['duplicate','duplicate','duplicate','stored']);
    assert.deepEqual(await counts(db),{receipts:1,inbox:1});
    assert.deepEqual(await db.one('select user_id::text,kind,title,body,data from notifications'),{
      user_id:f.recipientId,kind:'fleet_lease_due',title:'Срок аренды или лизинга',
      body:'Проверьте актуальные сроки договоров в автопарке.',data:{}
    });
  });
});
test('lease PG: final authorization loss rolls back receipt and inbox, later permitted attempt works',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=fixture();
    const denied={...f.authority,stillCurrent:async()=>false};
    assert.equal(await storeFleetLeaseReminder(db,f.candidate,denied),'unavailable');
    assert.deepEqual(await counts(db),{receipts:0,inbox:0});
    assert.equal(await storeFleetLeaseReminder(db,f.candidate,f.authority),'stored');
    assert.deepEqual(await counts(db),{receipts:1,inbox:1});
  });
});
test('lease PG: real inbox constraint failure rolls back the unique reservation',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=fixture();
    await db.query("alter table notifications add constraint reject_test_notice check (kind<>'fleet_lease_due')");
    assert.equal(await storeFleetLeaseReminder(db,f.candidate,f.authority),'unavailable');
    assert.deepEqual(await counts(db),{receipts:0,inbox:0});
    await db.query('alter table notifications drop constraint reject_test_notice');
    assert.equal(await storeFleetLeaseReminder(db,f.candidate,f.authority),'stored');
    assert.equal(await storeFleetLeaseReminder(db,f.candidate,f.authority),'duplicate');
    assert.deepEqual(await counts(db),{receipts:1,inbox:1});
  });
});
test('lease PG: missing authority and stale policy cannot reserve or create inbox rows',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const f=fixture();
    assert.equal(await storeFleetLeaseReminder(db,f.candidate,{...f.authority,readLocked:async()=>null}),'unavailable');
    assert.equal(await storeFleetLeaseReminder(db,f.candidate,{...f.authority,readLocked:async()=>({
      ...f.evidence,policy:{...f.evidence.policy,revision:'pref-2'}
    })}),'stale');
    assert.deepEqual(await counts(db),{receipts:0,inbox:0});
  });
});
