import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {setDisputeAssignment} from '../src/services/ownerDisputeAssignment.ts';
import {listDisputeAssignees,readDisputeStaffQueue} from '../src/services/ownerDisputeStaffQueue.ts';

test('staff queues isolate own assignments and admin fallback without expanding permissions',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),one=await t.login('+79991117771'),
      two=await t.login('+79991117772'),client=await t.login('+79991117773');
    for(const id of [one.id,two.id])await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[id]);
    const user=async(id:string)=>(await t.db.one<AuthUser>('select * from users where id=$1',[id]))!;
    const a=await user(admin.id),m1=await user(one.id),m2=await user(two.id),c=await user(client.id);
    const pick=await listDisputeAssignees(t.db,a);
    assert.deepEqual(pick.items.map(x=>x.id).sort(),[admin.id,one.id,two.id].sort());
    assert.equal(JSON.stringify(pick).includes('+7999'),false);
    await assert.rejects(listDisputeAssignees(t.db,m1),{status:403});
    const make=async()=>(await t.db.one<{id:string}>("insert into mod_cases(kind,title,text,priority) values('dispute','fixture','private payload',1) returning id"))!.id;
    const x=await make(),y=await make(),z=await make();
    for(const [caseId,assigneeId] of [[x,one.id],[y,two.id]])
      await setDisputeAssignment(t.db,a,caseId,{requestId:randomUUID(),generation:'0',expectedLastAssignmentId:null,assigneeId});
    const mine=await readDisputeStaffQueue(t.db,m1);
    assert.deepEqual(mine.items.map(r=>r.caseId),[x]);
    assert.deepEqual((await readDisputeStaffQueue(t.db,m2)).items.map(r=>r.caseId),[y]);
    assert.deepEqual((await readDisputeStaffQueue(t.db,a,'admin_queue')).items.map(r=>r.caseId),[z]);
    assert.equal(JSON.stringify(mine).includes('private payload'),false);
    await assert.rejects(readDisputeStaffQueue(t.db,m1,'admin_queue'),{status:403});
    await assert.rejects(readDisputeStaffQueue(t.db,c),{status:403});
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[one.id]);
    await assert.rejects(readDisputeStaffQueue(t.db,m1),{status:403});
    assert.deepEqual((await readDisputeStaffQueue(t.db,a,'admin_queue')).items.map(r=>r.caseId).sort(),[x,z].sort());
    assert.equal((await listDisputeAssignees(t.db,a)).items.some(r=>r.id===one.id),false);
    await t.db.query("update mod_cases set status='resolved' where id=$1",[y]);
    assert.equal((await readDisputeStaffQueue(t.db,m2)).items.length,0);
    await t.db.tx(async q=>{
      await q.query("update mod_cases set status='open' where id=$1",[y]);
      await q.query("insert into audit_log(actor_id,action,target,data) values($1,'mod.reopen',$2,'{}')",[admin.id,y]);
    });
    assert.equal((await readDisputeStaffQueue(t.db,m2)).items.length,0);
    assert.deepEqual((await readDisputeStaffQueue(t.db,a,'admin_queue')).items.map(r=>r.caseId).sort(),[x,y,z].sort());
    const limited=await readDisputeStaffQueue(t.db,a,'admin_queue',1);
    assert.equal(limited.items.length,1);assert.equal(limited.truncated,true);
  }finally{await t.close();}
});
test('temporary admin cannot list staff or read queues',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(listDisputeAssignees(t.db,actor),{status:403});
    await assert.rejects(readDisputeStaffQueue(t.db,actor),{status:403});
  }finally{await t.close();}
});
