import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readDisputeAssignment,setDisputeAssignment} from '../src/services/ownerDisputeAssignment.ts';

test('dispute assignment serializes concurrent requests, preserves audit, and falls back when access is revoked',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),worker=await t.login('+79991117771'),client=await t.login('+79991117772');
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[worker.id]);
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[worker.id]))!;
    const c=(await t.db.one<{id:string}>("insert into mod_cases(kind,title) values('dispute','fixture') returning id"))!;
    const first=await readDisputeAssignment(t.db,actor,c.id);
    assert.equal(first.routing,'admin_queue');
    const input={requestId:randomUUID(),generation:first.generation,expectedLastAssignmentId:null,assigneeId:worker.id};
    await assert.rejects(setDisputeAssignment(t.db,outsider,c.id,input),{status:403});
    await assert.rejects(setDisputeAssignment(t.db,actor,c.id,{...input,assigneeId:client.id}),{status:409});
    const same=await Promise.all(Array.from({length:6},()=>setDisputeAssignment(t.db,actor,c.id,input)));
    assert.equal(same.filter(x=>!x.replayed).length,1);
    assert.equal(new Set(same.map(x=>x.assignment.id)).size,1);
    await assert.rejects(setDisputeAssignment(t.db,actor,c.id,{...input,assigneeId:admin.id}),{status:409});
    await assert.rejects(setDisputeAssignment(t.db,actor,c.id,{...input,requestId:randomUUID(),assigneeId:admin.id}),{status:409});
    const assigned=await readDisputeAssignment(t.db,actor,c.id);
    assert.equal(assigned.effectiveAssigneeId,worker.id);
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[worker.id]);
    const fallback=await readDisputeAssignment(t.db,actor,c.id);
    assert.equal(fallback.recordedAssigneeId,worker.id);
    assert.equal(fallback.effectiveAssigneeId,null);
    assert.equal(fallback.routing,'admin_queue');
    const returned=await setDisputeAssignment(t.db,actor,c.id,{requestId:randomUUID(),generation:first.generation,expectedLastAssignmentId:assigned.latestAssignmentId,assigneeId:null});
    assert.equal(returned.assignment.assigneeId,null);
    assert.equal((await readDisputeAssignment(t.db,actor,c.id)).history.length,2);
    assert.equal((await t.db.one<{status:string}>('select status from mod_cases where id=$1',[c.id]))?.status,'open');
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(readDisputeAssignment(t.db,actor,c.id),{status:403});
  }finally{await t.close();}
});

test('reopened disputes do not inherit assignments from an earlier generation',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const c=(await t.db.one<{id:string}>("insert into mod_cases(kind,title) values('dispute','fixture') returning id"))!;
    const first=await readDisputeAssignment(t.db,actor,c.id);
    await setDisputeAssignment(t.db,actor,c.id,{requestId:randomUUID(),generation:first.generation,expectedLastAssignmentId:null,assigneeId:admin.id});
    await t.db.query("update mod_cases set status='resolved' where id=$1",[c.id]);
    assert.equal((await readDisputeAssignment(t.db,actor,c.id)).routing,'source_resolved');
    await t.db.tx(async q=>{
      await q.query("update mod_cases set status='open' where id=$1",[c.id]);
      await q.query("insert into audit_log(actor_id,action,target,data) values($1,'mod.reopen',$2,'{}')",[admin.id,c.id]);
    });
    const reopened=await readDisputeAssignment(t.db,actor,c.id);
    assert.notEqual(reopened.generation,first.generation);
    assert.equal(reopened.routing,'admin_queue');
    assert.equal(reopened.latestAssignmentId,null);
    assert.equal(reopened.history.length,1);
    await assert.rejects(setDisputeAssignment(t.db,actor,c.id,{requestId:randomUUID(),generation:first.generation,expectedLastAssignmentId:null,assigneeId:admin.id}),{status:409});
    await setDisputeAssignment(t.db,actor,c.id,{requestId:randomUUID(),generation:reopened.generation,expectedLastAssignmentId:null,assigneeId:admin.id});
    assert.equal((await readDisputeAssignment(t.db,actor,c.id)).effectiveAssigneeId,admin.id);
  }finally{await t.close();}
});
