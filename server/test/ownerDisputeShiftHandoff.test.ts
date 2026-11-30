import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {autoAssignDispute,handoffDisputeShift,readDisputeAssignment,setDisputeAssignment} from '../src/services/ownerDisputeAssignment.ts';
import {readDisputeSla} from '../src/services/ownerDisputeSlaRead.ts';

test('handoff moves an automatic case once under concurrent calls, preserves original deadline and respects manual overrides',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),first=await t.login('+79991117771'),second=await t.login('+79991117772');
    for(const u of [first,second])await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[u.id]);
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const now=(await t.db.one<{now:Date}>('select now() as now'))!.now.getTime();
    const active={startAt:now-60000,endAt:now+600000,capacity:1},ended={startAt:now-600000,endAt:now-1000,capacity:1};
    const policy=(outgoing:boolean)=>({enabled:true,roster:{version:outgoing?'next-shift':'first-shift',staff:[
      {staffId:first.id,shifts:[outgoing?ended:active]},
      {staffId:second.id,shifts:[outgoing?active:ended]}]}});
    const make=async()=>(await t.db.one<{id:string}>("insert into mod_cases(kind,title) values('dispute','fixture') returning id"))!.id;
    const caseId=await make();
    assert.equal((await autoAssignDispute(t.db,actor,caseId,policy(false))).status,'assigned');
    const before=await readDisputeAssignment(t.db,actor,caseId);
    const rule={dueAfterMs:3600000,remindBeforeMs:60000,escalateAfterMs:60000,unassignedAfterMs:60000};
    const sla={version:'test',rules:{1:rule,2:rule,3:rule}};
    const deadline=(await readDisputeSla(t.db,actor,sla)).items.find(x=>x.caseId===caseId)?.dueAt;
    const expected={generation:before.generation,expectedLastAssignmentId:before.latestAssignmentId!};
    assert.equal((await handoffDisputeShift(t.db,actor,caseId,expected)).status,'disabled');
    assert.equal((await handoffDisputeShift(t.db,actor,caseId,expected,policy(false))).status,'keep_current');
    const results=await Promise.all([handoffDisputeShift(t.db,actor,caseId,expected,policy(true)),handoffDisputeShift(t.db,actor,caseId,expected,policy(true))]);
    assert.deepEqual(results.map(r=>r.status).sort(),['assignment_changed','transferred']);
    const after=await readDisputeAssignment(t.db,actor,caseId);
    assert.equal(after.effectiveAssigneeId,second.id);
    assert.equal((await readDisputeSla(t.db,actor,sla)).items.find(x=>x.caseId===caseId)?.dueAt,deadline);
    const manual=await make();
    await setDisputeAssignment(t.db,actor,manual,{requestId:randomUUID(),generation:'0',expectedLastAssignmentId:null,assigneeId:first.id});
    const m=await readDisputeAssignment(t.db,actor,manual);
    assert.equal((await handoffDisputeShift(t.db,actor,manual,{generation:m.generation,expectedLastAssignmentId:m.latestAssignmentId!},policy(true))).status,'manual_or_fallback');
    assert.equal((await readDisputeAssignment(t.db,actor,manual)).effectiveAssigneeId,first.id);
  }finally{await t.close();}
});

test('missing outgoing schedule is unknown; full next shift falls back once and does not undo a manual decision',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),first=await t.login('+79991117771'),second=await t.login('+79991117772');
    for(const u of [first,second])await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[u.id]);
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const now=(await t.db.one<{now:Date}>('select now() as now'))!.now.getTime();
    const active={startAt:now-60000,endAt:now+600000,capacity:1},ended={startAt:now-600000,endAt:now-1000,capacity:1};
    const policy={enabled:true,roster:{version:'test',staff:[{staffId:first.id,shifts:[active]}]}};
    const make=async()=>(await t.db.one<{id:string}>("insert into mod_cases(kind,title) values('dispute','fixture') returning id"))!.id;
    const a=await make(),b=await make();
    await autoAssignDispute(t.db,actor,a,policy);
    await setDisputeAssignment(t.db,actor,b,{requestId:randomUUID(),generation:'0',expectedLastAssignmentId:null,assigneeId:second.id});
    const before=await readDisputeAssignment(t.db,actor,a);
    const expected={generation:before.generation,expectedLastAssignmentId:before.latestAssignmentId!};
    const next={enabled:true,roster:{version:'test-next',staff:[{staffId:second.id,shifts:[active]}]}};
    assert.equal((await handoffDisputeShift(t.db,actor,a,expected,next)).status,'load_unavailable');
    next.roster.staff.push({staffId:first.id,shifts:[ended]});
    assert.equal((await handoffDisputeShift(t.db,actor,a,expected,next)).status,'admin_queue');
    const after=await readDisputeAssignment(t.db,actor,a);
    assert.equal(after.effectiveAssigneeId,null);
    assert.equal(after.history.length,2);
    assert.equal((await handoffDisputeShift(t.db,actor,a,{generation:after.generation,expectedLastAssignmentId:after.latestAssignmentId!},next)).status,'manual_or_fallback');
    assert.equal((await autoAssignDispute(t.db,actor,a,next)).status,'already_routed');
  }finally{await t.close();}
});
