import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {planFleetLeaseReminders} from '../src/domain/fleetLeaseReminder.ts';
import type {LeaseRevision} from '../src/domain/fleetLeaseDeadline.ts';
import {createFleetLeaseReminderGrantBinding} from '../src/services/fleetLeaseReminderGrantBinding.ts';
import {storeFleetLeaseReminder} from '../src/services/fleetLeaseReminderInbox.ts';
import {storeFleetLeaseReminderBatch} from '../src/services/fleetLeaseReminderBatch.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),recipientId=id(2),membershipId=id(3),authorityEpoch=id(4),vehicleId=id(5);
const scope={organizationId,recipientId};
const revision:LeaseRevision={organizationId,authorityEpoch,contractId:'contract-a',vehicleId,
  kind:'leasing',revision:1,state:'confirmed',endOn:'2026-12-09'};
function fixture(){
  let enabled=true,live=true,owner=true,member=membershipId,sourceAllowed=true,day='2026-12-02',
    sourceEpoch=authorityEpoch,preferenceEpoch=authorityEpoch,preferenceEnabled=true,coverage:'complete'|'partial'='complete',
    sourceVehicles=[{vehicleId,vehicleEpoch:'v1'}],revokeAfterInsert=false;
  let receipts=new Set<string>(),notifications=0;
  const events:string[]=[];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const draft=new Set(receipts);let inbox=notifications,readonly=false;
    const q={one:async()=>({day}),query:async(sql:string,p:unknown[]=[])=>{
      if(sql.includes('repeatable read read only')){readonly=true;return [];}
      if(sql.startsWith('set local'))return [];
      if(readonly)assert.doesNotMatch(sql,/for update|^insert|^update/i);
      if(sql.includes('from fleet_lease_preference_grants')){
        events.push(sql.endsWith('for update')?'grant-lock':'grant-read');assert.deepEqual(p,[organizationId,recipientId]);
        return live?[{organization_id:organizationId,recipient_id:recipientId,authority_epoch:authorityEpoch,
          grant_revision:id(6),membership_id:membershipId,approval_evidence_id:'approved-evidence',
          vehicle_manifest:[{vehicleId,vehicleEpoch:'v1'}]}]:[];
      }
      if(sql.includes('from users'))return owner?[{actor_id:recipientId}]:[];
      if(sql.includes('from fleet_lease_reminder_preferences'))return [{organization_id:organizationId,
        recipient_id:recipientId,authority_epoch:preferenceEpoch,revision:id(7),enabled:preferenceEnabled,
        lead_days:preferenceEnabled?[7]:[]}];
      if(sql.includes('select receipt_key'))return Array.from(draft).filter(k=>(p[0] as string[]).includes(k)).map(receipt_key=>({receipt_key}));
      if(sql.includes('insert into fleet_lease_reminder_receipts')){
        const key=String(p[0]);if(draft.has(key))return [];
        draft.add(key);return [{receipt_key:key}];
      }
      if(sql.includes('insert into notifications')){
        inbox++;assert.equal(p[0],recipientId);assert.deepEqual(p[4],{});
        if(revokeAfterInsert)sourceAllowed=false;
        return [];
      }
      throw Error('unexpected query: '+sql);
    }} as unknown as Queryable;
    const result=await fn(q);receipts=draft;notifications=inbox;return result;
  }} as unknown as Db;
  const deps=createFleetLeaseReminderGrantBinding({
    lockOrganization:async(_q,o,r)=>{events.push('organization');return o===organizationId&&r===recipientId;},
    membership:async()=>member
  },{
    read:async(_q,_a,locked)=>{
      events.push(locked?'source-lock':'source-read');
      return {snapshot:{organizationId,authorityEpoch:sourceEpoch,coverage,asOf:day,revisions:[{...revision,authorityEpoch:sourceEpoch}]},
        vehicles:sourceVehicles};
    },
    stillCurrent:async()=>sourceAllowed
  },()=>enabled);
  const batch=()=>storeFleetLeaseReminderBatch(db,scope,{...deps,enabled:()=>enabled},10);
  const candidate=async()=>await db.tx(async q=>{
    const view=await deps.source.read(q,scope);assert.ok(view);
    const plan=planFleetLeaseReminders(view);assert.equal(plan.status,'complete');assert.equal(plan.candidates.length,1);
    return plan.candidates[0]!;
  });
  return {db,deps,batch,candidate,events,counts:()=>[receipts.size,notifications],
    revoke:()=>{live=false;},loseOwner:()=>{owner=false;},replaceMembership:()=>{member=id(9);},
    changeSourceEpoch:()=>{sourceEpoch=id(9);},changeVehicleEpoch:()=>{sourceVehicles=[{vehicleId,vehicleEpoch:'v2'}];},
    partial:()=>{coverage='partial';},denySource:()=>{sourceAllowed=false;},disable:()=>{enabled=false;},
    oldConsent:()=>{preferenceEpoch=id(9);},optOut:()=>{preferenceEnabled=false;},
    tomorrow:()=>{day='2026-12-03';},failFinal:()=>{revokeAfterInsert=true;}};
}
test('batch uses readonly planning and locked delivery, writes one generic notification and durable receipt',async()=>{
  const m=fixture();const first=await m.batch();assert.equal(first.stored,1);assert.deepEqual(m.counts(),[1,1]);
  assert.ok(m.events.indexOf('organization')<m.events.indexOf('grant-lock'));
  assert.ok(m.events.indexOf('grant-lock')<m.events.indexOf('source-lock'));
  assert.equal((await m.batch()).stored,0);assert.deepEqual(m.counts(),[1,1]);
});
test('revoked grant, inactive owner, membership replacement and denied independent source block planning',async()=>{
  for(const action of ['revoke','loseOwner','replaceMembership','denySource'] as const){
    const m=fixture();m[action]();assert.equal((await m.batch()).status,'unavailable');assert.deepEqual(m.counts(),[0,0]);
  }
});
test('mismatched canonical epoch, vehicle epoch or partial source deny planning',async()=>{
  for(const action of ['changeSourceEpoch','changeVehicleEpoch','partial'] as const){
    const m=fixture();m[action]();assert.equal((await m.batch()).status,'unavailable');assert.deepEqual(m.counts(),[0,0]);
  }
});
test('missing current consent never inherits old epoch or disabled preferences',async()=>{
  for(const action of ['oldConsent','optOut'] as const){
    const m=fixture();m[action]();const r=await m.batch();assert.equal(r.status,'complete');assert.equal(r.stored,0);
    assert.deepEqual(m.counts(),[0,0]);
  }
});
test('previously planned candidate cannot survive grant revocation or opt-out',async()=>{
  for(const [action,outcome] of [['revoke','unavailable'],['optOut','stale'],['tomorrow','stale']] as const){
    const m=fixture(),c=await m.candidate();m[action]();
    assert.equal(await storeFleetLeaseReminder(m.db,c,m.deps.authority),outcome);assert.deepEqual(m.counts(),[0,0]);
  }
});
test('denial after inbox insertion rolls back both notification and receipt',async()=>{
  const m=fixture();m.failFinal();const r=await m.batch();assert.equal(r.status,'partial');assert.equal(r.unavailable,1);
  assert.deepEqual(m.counts(),[0,0]);
});
test('worker gate closes without writes; direct receipt reservation without locked scope rejects',async()=>{
  const m=fixture(),c=await m.candidate();
  await assert.rejects(m.db.tx(q=>m.deps.authority.reserve(q,c)));
  m.disable();assert.equal((await m.batch()).status,'disabled');
  assert.equal(await storeFleetLeaseReminder(m.db,c,m.deps.authority),'unavailable');
  assert.deepEqual(m.counts(),[0,0]);
});
