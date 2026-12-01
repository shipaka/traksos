import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeReminderPreferences,readLockedComponentReminderConsent} from '../src/services/componentReminderPreferenceStore.ts';
import {ComponentReminderRunner} from '../src/services/componentReminderRunner.ts';
import type {Db,Queryable} from '../src/db/index.ts';
const org='00000000-0000-4000-8000-000000000001';
const prefs={inboxEnabled:true,dateLeadDays:[1,30,7],mileageUpcoming:true,mileageReached:false};
test('explicit consent and distinct date leads',async()=>{
  assert.deepEqual(normalizeReminderPreferences(prefs).dateLeadDays,[30,7,1]);
  assert.throws(()=>normalizeReminderPreferences({...prefs,dateLeadDays:[7,7]}));
  const q={one:async()=>null} as unknown as Queryable;
  assert.equal((await readLockedComponentReminderConsent(q,org,org,org)).inboxEnabled,false);
});
test('disabled or leased organizations skip without scanning',async()=>{
  const db={driver:'pg',one:async()=>null} as unknown as Db;
  const runner=new ComponentReminderRunner(db,{storeBatch:async()=>{throw Error('unexpected scan');}});
  assert.deepEqual(await runner.tick(org),{status:'skipped'});
});
test('one tick uses bounded batch and saves cursor under lease',async()=>{
  const calls:unknown[][]=[];
  const db={driver:'pg',one:async(_sql:string,args:unknown[])=>{calls.push(args);return calls.length===1?{cursor:null,scan_day:null}:{organization_id:org};}} as unknown as Db;
  const runner=new ComponentReminderRunner(db,{storeBatch:async(o,after,limit)=>{
    assert.equal(o,org);assert.equal(after,null);assert.equal(limit,100);
    return {examined:1,stored:1,marked:1,nextCursor:null};
  }},300,()=>Date.parse('2026-12-01T10:00:00Z'));
  assert.equal((await runner.tick(org)).status,'processed');
  assert.equal(calls[0][1],calls[1][1]);assert.equal(calls[1][4],300);
});
