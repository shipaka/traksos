import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {leasePgEnabled,withLeaseCandidatePg} from './fleetLeaseReminderPostgresHarness.ts';
import {createFleetLeaseReminderRetention} from '../src/services/fleetLeaseReminderRetention.ts';
import {createFleetLeaseReminderBacklog} from '../src/services/fleetLeaseReminderBacklog.ts';

const pgOnly={skip:!leasePgEnabled,timeout:30000};
const grantSql=`insert into fleet_lease_preference_grants
  (grant_revision,authority_epoch,organization_id,recipient_id,membership_id,approval_evidence_id,vehicle_manifest)
  values($1,$2,$3,$4,$5,'synthetic-approval','[]'::jsonb)`;
test('lease PG: one live grant, irreversible revocation and retained epoch history',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const recipient=randomUUID(),org=randomUUID(),member=randomUUID(),first=randomUUID(),epoch=randomUUID();
    await db.query(grantSql,[first,epoch,org,recipient,member]);
    await assert.rejects(db.query(grantSql,[randomUUID(),randomUUID(),org,recipient,member]),{code:'23505'});
    await assert.rejects(db.query("update fleet_lease_preference_grants set approval_evidence_id='other' where grant_revision=$1",[first]),{code:'P0001'});
    await db.query('update fleet_lease_preference_grants set revoked_at=clock_timestamp() where grant_revision=$1',[first]);
    await assert.rejects(db.query('update fleet_lease_preference_grants set revoked_at=null where grant_revision=$1',[first]),{code:'P0001'});
    await assert.rejects(db.query('delete from fleet_lease_preference_grants where grant_revision=$1',[first]),{code:'P0001'});
    await assert.rejects(db.query('truncate fleet_lease_preference_grants'),{code:'P0001'});
    await assert.rejects(db.query(grantSql,[randomUUID(),epoch,org,recipient,member]),{code:'23505'});
    await db.query(grantSql,[randomUUID(),randomUUID(),org,recipient,member]);
    assert.deepEqual(await db.one('select count(*)::int as total,count(*) filter(where revoked_at is null)::int as live from fleet_lease_preference_grants'),{total:2,live:1});
  });
});
test('lease PG: preference constraints reject invalid consent and invalid lead days',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const org=randomUUID(),recipient=randomUUID(),epoch=randomUUID();
    const sql=`insert into fleet_lease_reminder_preferences
      (organization_id,recipient_id,authority_epoch,revision,enabled,lead_days)
      values($1,$2,$3,$4,$5,$6::integer[])`;
    for(const [enabled,days] of [[true,[]],[false,[7]],[true,[-1]],[true,[367]],[true,[null]],
      [true,Array.from({length:13},(_,i)=>i)]] as [boolean,(number|null)[]][])
      await assert.rejects(db.query(sql,[org,recipient,epoch,randomUUID(),enabled,days]),{code:'23514'});
    await db.query(sql,[org,recipient,epoch,randomUUID(),true,[7,14]]);
    await assert.rejects(db.query(sql,[org,recipient,epoch,randomUUID(),false,[]]),{code:'23505'});
    assert.deepEqual(await db.one('select enabled,lead_days from fleet_lease_reminder_preferences'),{enabled:true,lead_days:[7,14]});
  });
});
test('lease PG: queue claim shape, attempt cap and daily unique identity',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    const g=randomUUID(),org=randomUUID(),recipient=randomUUID(),epoch=randomUUID();
    const sql=`insert into fleet_lease_reminder_queue
      (business_day,grant_revision,organization_id,recipient_id,authority_epoch)
      values('2026-12-01',$1,$2,$3,$4)`;
    await db.query(sql,[g,org,recipient,epoch]);
    await assert.rejects(db.query(sql,[g,org,recipient,epoch]),{code:'23505'});
    await assert.rejects(db.query("update fleet_lease_reminder_queue set state='running'"),{code:'23514'});
    await assert.rejects(db.query('update fleet_lease_reminder_queue set attempts=129'),{code:'23514'});
    await db.query("update fleet_lease_reminder_queue set state='running',claim_token=$1,lease_until=clock_timestamp()+interval '1 minute',attempts=1",[randomUUID()]);
    await assert.rejects(db.query("update fleet_lease_reminder_queue set state='done'"),{code:'23514'});
    await db.query("update fleet_lease_reminder_queue set state='done',claim_token=null,lease_until=null");
    assert.deepEqual(await db.one('select state,attempts from fleet_lease_reminder_queue'),{state:'done',attempts:1});
  });
});
test('lease PG: actual retention removes bounded terminal rows, preserves old unfinished and receipts',pgOnly,async()=>{
  await withLeaseCandidatePg(async db=>{
    for(const [state,age] of [['done',40],['exhausted',40],['pending',40],['done',0],['pending',-1]] as const){
      await db.query(`insert into fleet_lease_reminder_queue
        (business_day,grant_revision,organization_id,recipient_id,authority_epoch,state)
        values((clock_timestamp() at time zone 'Europe/Moscow')::date-$1::int,$2,$3,$4,$5,$6)`,
        [age,randomUUID(),randomUUID(),randomUUID(),randomUUID(),state]);
    }
    await db.query('insert into fleet_lease_reminder_receipts(receipt_key) values($1)',['a'.repeat(64)]);
    await db.query("insert into fleet_lease_reminder_monitor_budget(scope_key,bucket,used) values($1,floor(extract(epoch from clock_timestamp())/60)::bigint-2000,1)",['b'.repeat(64)]);
    const retention=createFleetLeaseReminderRetention(db,{enabled:true,terminalDays:30,budgetMinutes:1440,batchSize:1,allowMaintenance:()=>true})!;
    assert.deepEqual(await retention.run(),{status:'complete',terminalRemoved:1,budgetRemoved:1});
    assert.deepEqual(await retention.run(),{status:'complete',terminalRemoved:1,budgetRemoved:0});
    assert.deepEqual(await db.one('select count(*)::int as total from fleet_lease_reminder_receipts'),{total:1});
    const backlog=createFleetLeaseReminderBacklog(db,{enabled:true,sampleLimit:10,allowObservation:()=>true})!;
    const result=await backlog.read();assert.ok(result);
    assert.deepEqual(result.pastPending,{count:1,truncated:false});
    assert.deepEqual(result.pastRunning,{count:0,truncated:false});
    assert.deepEqual(result.futureJobs,{count:1,truncated:false});
    assert.deepEqual(await db.one('select count(*)::int as total from fleet_lease_reminder_queue'),{total:3});
  });
});
