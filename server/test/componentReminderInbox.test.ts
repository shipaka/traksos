import test from 'node:test';
import assert from 'node:assert/strict';
import {componentReminderStages,componentReminderKey,type CurrentComponentReminder,type ComponentReminderIdentity} from '../src/domain/componentReminderPolicy.ts';
import {ComponentReminderInbox,type ComponentReminderSource} from '../src/services/componentReminderInbox.ts';
import type {Db,Queryable} from '../src/db/index.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const identity:ComponentReminderIdentity={organizationId:id(1),vehicleId:id(2),componentId:id(3),installationEventId:id(4),policyRevisionId:id(5),recipientId:id(6)};
const now=Date.parse('2026-12-01T22:00:00Z'),due=Date.parse('2026-12-02T22:00:00Z');
const current:CurrentComponentReminder={identity,asOfMs:now,recipientRole:'mechanic',responsibilityVerified:true,
  preferences:{inboxEnabled:true,dateLeadDays:[1],mileageUpcoming:true,mileageReached:true},
  item:{componentId:id(3),installationEventId:id(4),policyRevisionId:id(5),label:'Шина',dueAtMs:due,
    time:{status:'upcoming',remaining:due-now},km:{status:'upcoming',remaining:50},status:'upcoming'}};
test('Moscow exact-day and mileage triggers combine; no default opt-in',()=>{
  assert.deepEqual(componentReminderStages(current,now),['date_1','km_upcoming']);
  assert.deepEqual(componentReminderStages({...current,preferences:{...current.preferences,inboxEnabled:false}},now),[]);
  assert.deepEqual(componentReminderStages({...current,preferences:{inboxEnabled:true,dateLeadDays:[],mileageUpcoming:false,mileageReached:false}},now),[]);
});
test('reached and exceeded share one stage; unknown mileage produces no mileage trigger',()=>{
  for(const [status,remaining] of [['due',0],['overdue',-1]] as const){
    const c:CurrentComponentReminder={...current,item:{...current.item,km:{status,remaining},status}};
    assert.deepEqual(componentReminderStages(c,now),['date_1','km_reached']);
  }
  assert.deepEqual(componentReminderStages({...current,item:{...current.item,km:{status:'unknown',remaining:null}}},now),['date_1']);
});
test('changed policy, wrong snapshot and duplicate preferences fail closed',()=>{
  assert.throws(()=>componentReminderStages({...current,item:{...current.item,policyRevisionId:id(9)}},now),/invalid_component_reminder_evidence/);
  assert.throws(()=>componentReminderStages(current,now+1),/invalid_component_reminder_evidence/);
  assert.throws(()=>componentReminderStages({...current,preferences:{...current.preferences,dateLeadDays:[1,1]}},now),/invalid_component_reminder_preferences/);
});
function fixture(){
  const marks=new Set<string>(),inbox:unknown[][]=[];
  let fail=false;
  const q={
    one:async(sql:string,params:unknown[])=>{
      if(sql.includes('from users'))return {id:params[0]};
      const key=JSON.stringify(params);
      if(marks.has(key))return null;
      marks.add(key);return {stage:params[6]};
    },
    query:async(sql:string,params:unknown[])=>{
      if(sql.includes('insert into notifications')){if(fail)throw new Error('inbox_failed');inbox.push(params);}
      return [];
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    const before=[...marks],length=inbox.length;
    try{return await fn(q);}catch(e){marks.clear();before.forEach(k=>marks.add(k));inbox.length=length;throw e;}
  }} as unknown as Db;
  const source:ComponentReminderSource={scan:async()=>[identity],lockCurrent:async()=>current};
  return {db,source,marks,inbox,setFail:(v:boolean)=>{fail=v;}};
}
test('new stages store one generic notification; retry stores nothing',async()=>{
  const f=fixture(),job=new ComponentReminderInbox(f.db,f.source,()=>now);
  assert.deepEqual(await job.storeBatch(identity.organizationId),{examined:1,stored:1,marked:2,nextCursor:null});
  assert.equal((await job.storeBatch(identity.organizationId)).stored,0);
  assert.equal(f.inbox.length,1);assert.equal(f.marks.size,2);
  assert.deepEqual(f.inbox[0][4],{kind:'component_service_review'});
  assert.equal(JSON.stringify(f.inbox[0]).includes(identity.vehicleId),false);
});
test('revoked responsibility or opted-out recipient does not store a notice',async()=>{
  const f=fixture();
  const job=new ComponentReminderInbox(f.db,{...f.source,lockCurrent:async()=>null},()=>now);
  assert.equal((await job.storeBatch(identity.organizationId)).stored,0);
  const opted=new ComponentReminderInbox(f.db,{...f.source,lockCurrent:async()=>({...current,preferences:{...current.preferences,inboxEnabled:false}})},()=>now);
  assert.equal((await opted.storeBatch(identity.organizationId)).stored,0);
  assert.equal(f.marks.size,0);
});
test('failed inbox write is retriable and marker rolls back in transaction fixture',async()=>{
  const f=fixture(),job=new ComponentReminderInbox(f.db,f.source,()=>now);
  f.setFail(true);await assert.rejects(job.storeBatch(identity.organizationId),/inbox_failed/);
  assert.equal(f.marks.size,0);f.setFail(false);
  assert.equal((await job.storeBatch(identity.organizationId)).stored,1);
});
test('cursor advances over stale rows; cross-org or duplicate scan rejected',async()=>{
  const f=fixture(),next={...identity,recipientId:id(7)};
  const source={...f.source,scan:async()=>[identity,next],lockCurrent:async()=>null};
  const job=new ComponentReminderInbox(f.db,source,()=>now);
  assert.equal((await job.storeBatch(identity.organizationId,null,1)).nextCursor,componentReminderKey(identity));
  await assert.rejects(job.storeBatch(id(9),componentReminderKey(identity)),/invalid_component_reminder_cursor/);
  await assert.rejects(new ComponentReminderInbox(f.db,{...source,scan:async()=>[identity,identity]},()=>now)
    .storeBatch(identity.organizationId),/invalid_component_reminder_scan/);
});
