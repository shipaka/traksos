import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readVerificationAssignment,setVerificationAssignment,readVerificationStaffQueue} from '../src/services/ownerVerificationAssignment.ts';

test('verification delegation preserves existing document decision and scopes staff queues',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),worker=await t.login('+79991117771'),master=await t.login('+79995550101','master');
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[worker.id]);
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',name:'Private fixture',specialties:['electric']},master.token));
    await t.db.query("update performer_profiles set verification='pending',submitted_at=now() where user_id=$1",[master.id]);
    const user=async(id:string)=>(await t.db.one<AuthUser>('select * from users where id=$1',[id]))!;
    const a=await user(admin.id),m=await user(worker.id);
    const initial=await readVerificationAssignment(t.db,a,master.id);
    assert.equal(initial.routing,'admin_queue');
    const input={requestId:randomUUID(),submissionVersion:initial.submissionVersion!,expectedLastAssignmentId:null,assigneeId:worker.id};
    await assert.rejects(setVerificationAssignment(t.db,m,master.id,input),{status:403});
    const results=await Promise.all(Array.from({length:5},()=>setVerificationAssignment(t.db,a,master.id,input)));
    assert.equal(results.filter(r=>!r.replayed).length,1);
    const mine=await readVerificationStaffQueue(t.db,m);
    assert.equal(mine.items[0].subjectId,master.id);
    assert.equal(JSON.stringify(mine).includes('Private fixture'),false);
    assert.equal((await readVerificationStaffQueue(t.db,a,'admin_queue')).items.length,0);
    await assert.rejects(readVerificationStaffQueue(t.db,m,'admin_queue'),{status:403});
    assert.equal((await t.db.one<{verification:string}>('select verification from performer_profiles where user_id=$1',[master.id]))?.verification,'pending');
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[worker.id]);
    assert.equal((await readVerificationStaffQueue(t.db,a,'admin_queue')).items[0].subjectId,master.id);
    await assert.rejects(readVerificationStaffQueue(t.db,m),{status:403});
    await t.db.query("update performer_profiles set verification='approved' where user_id=$1",[master.id]);
    assert.equal((await readVerificationAssignment(t.db,a,master.id)).routing,'source_not_pending');
    assert.equal((await setVerificationAssignment(t.db,a,master.id,input)).replayed,true);
  }finally{await t.close();}
});

test('new submitted package does not inherit old responsibility or accept stale assignment',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),master=await t.login('+79995550102','master');
    const a=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',name:'Fixture',specialties:['electric']},master.token));
    await t.db.query("update performer_profiles set verification='pending',submitted_at=now()-interval '1 minute' where user_id=$1",[master.id]);
    const old=await readVerificationAssignment(t.db,a,master.id);
    const input={requestId:randomUUID(),submissionVersion:old.submissionVersion!,expectedLastAssignmentId:null,assigneeId:admin.id};
    await setVerificationAssignment(t.db,a,master.id,input);
    await t.db.query("update performer_profiles set submitted_at=null where user_id=$1",[master.id]);
    assert.equal((await readVerificationAssignment(t.db,a,master.id)).routing,'source_not_pending');
    await t.db.query("update performer_profiles set submitted_at=now() where user_id=$1",[master.id]);
    const next=await readVerificationAssignment(t.db,a,master.id);
    assert.notEqual(next.submissionVersion,old.submissionVersion);
    assert.equal(next.routing,'admin_queue');assert.equal(next.latestAssignmentId,null);assert.equal(next.history.length,1);
    await assert.rejects(setVerificationAssignment(t.db,a,master.id,{...input,requestId:randomUUID()}),{status:409});
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(readVerificationAssignment(t.db,a,master.id),{status:403});
  }finally{await t.close();}
});
