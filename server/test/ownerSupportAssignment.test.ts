import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readSupportAssignment,setSupportAssignment,readSupportStaffQueue} from '../src/services/ownerSupportAssignment.ts';
test('support uses canonical assignee, preserves first reply SLA, and serializes explicit assignments',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),worker=await t.login('+79991117771'),client=await t.login('+79991117772');
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[worker.id]);
    const user=async(id:string)=>(await t.db.one<AuthUser>('select * from users where id=$1',[id]))!;
    const a=await user(admin.id),m=await user(worker.id),c=await user(client.id);
    const id=(await t.db.one<{id:string}>("insert into support_tickets(user_id,topic) values($1,'private topic') returning id",[client.id]))!.id;
    const before=await t.db.one("select sla_deadline_at,first_staff_reply_at,updated_at,status from support_tickets where id=$1",[id]);
    const input={requestId:randomUUID(),expectedAssigneeId:null,expectedLastAssignmentId:null,assigneeId:worker.id};
    assert.equal((await readSupportAssignment(t.db,a,id)).routing,'admin_queue');
    await assert.rejects(setSupportAssignment(t.db,m,id,input),{status:403});
    await assert.rejects(setSupportAssignment(t.db,a,id,{...input,assigneeId:client.id}),{status:409});
    const same=await Promise.all(Array.from({length:5},()=>setSupportAssignment(t.db,a,id,input)));
    assert.equal(same.filter(r=>!r.replayed).length,1);
    assert.deepEqual(await t.db.one("select sla_deadline_at,first_staff_reply_at,updated_at,status from support_tickets where id=$1",[id]),before);
    assert.equal((await t.db.one<{assignee_id:string}>('select assignee_id from support_tickets where id=$1',[id]))?.assignee_id,worker.id);
    const mine=await readSupportStaffQueue(t.db,m);
    assert.equal(mine.items[0].ticketId,id);
    assert.equal(JSON.stringify(mine).includes('private topic'),false);
    assert.equal((await readSupportStaffQueue(t.db,a,'admin_queue')).items.length,0);
    await assert.rejects(readSupportStaffQueue(t.db,m,'admin_queue'),{status:403});
    await assert.rejects(readSupportStaffQueue(t.db,c),{status:403});
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[worker.id]);
    assert.equal((await readSupportStaffQueue(t.db,a,'admin_queue')).items[0].ticketId,id);
    await assert.rejects(readSupportStaffQueue(t.db,m),{status:403});
    const assigned=await readSupportAssignment(t.db,a,id);
    assert.equal(assigned.effectiveAssigneeId,null);
    assert.equal(assigned.historyCoverage,'explicit_admin_assignments_only');
    await setSupportAssignment(t.db,a,id,{requestId:randomUUID(),expectedAssigneeId:worker.id,expectedLastAssignmentId:assigned.latestAssignmentId,assigneeId:null});
    await assert.rejects(setSupportAssignment(t.db,a,id,{...input,requestId:randomUUID()}),{status:409});
    await t.db.query("update support_tickets set status='closed' where id=$1",[id]);
    assert.equal((await readSupportStaffQueue(t.db,a,'admin_queue')).items.length,0);
    assert.equal((await setSupportAssignment(t.db,a,id,input)).replayed,true);
  }finally{await t.close();}
});
test('existing support first staff reply can claim an unassigned ticket; stale explicit assignment rejected',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117772');
    const a=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const id=(await t.db.one<{id:string}>("insert into support_tickets(user_id,topic) values($1,'fixture') returning id",[client.id]))!.id;
    const input={requestId:randomUUID(),expectedAssigneeId:null,expectedLastAssignmentId:null,assigneeId:admin.id};
    await t.app.support.post(a,id,'Тестовый ответ');
    await assert.rejects(setSupportAssignment(t.db,a,id,input),{status:409});
    const current=await readSupportAssignment(t.db,a,id);
    assert.equal(current.effectiveAssigneeId,admin.id);
    assert.equal(current.latestAssignmentId,null);
    assert.equal(current.history.length,0);
    assert.ok((await t.db.one<{first_staff_reply_at:Date}>('select first_staff_reply_at from support_tickets where id=$1',[id]))?.first_staff_reply_at);
  }finally{await t.close();}
});
