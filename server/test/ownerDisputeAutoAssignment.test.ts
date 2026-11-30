import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {autoAssignDispute,readDisputeAssignment,setDisputeAssignment} from '../src/services/ownerDisputeAssignment.ts';

test('concurrent auto assignments reserve configured capacity and do not overwrite manual decisions',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),worker=await t.login('+79991117771');
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[worker.id]);
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const clock=(await t.db.one<{now:Date}>('select now() as now'))!.now.getTime();
    const policy={enabled:true,roster:{version:'test',staff:[{staffId:worker.id,shifts:[{startAt:clock-60000,endAt:clock+600000,capacity:1}]}]}};
    const make=async()=>(await t.db.one<{id:string}>("insert into mod_cases(kind,title) values('dispute','fixture') returning id"))!.id;
    const a=await make(),b=await make();
    assert.equal((await autoAssignDispute(t.db,actor,a)).status,'disabled');
    const results=await Promise.all([autoAssignDispute(t.db,actor,a,policy),autoAssignDispute(t.db,actor,b,policy)]);
    assert.deepEqual(results.map(r=>r.status).sort(),['admin_queue','assigned']);
    const assigned=results[0].status==='assigned'?a:b,other=assigned===a?b:a;
    assert.equal((await autoAssignDispute(t.db,actor,assigned,policy)).status,'already_routed');
    const before=await readDisputeAssignment(t.db,actor,assigned);
    assert.equal(before.effectiveAssigneeId,worker.id);
    await setDisputeAssignment(t.db,actor,assigned,{requestId:randomUUID(),generation:before.generation,expectedLastAssignmentId:before.latestAssignmentId,assigneeId:null});
    assert.equal((await autoAssignDispute(t.db,actor,assigned,policy)).status,'already_routed');
    assert.equal((await autoAssignDispute(t.db,actor,other,policy)).status,'assigned');
    const entries=await t.db.query<{mode:string}>("select data->>'mode' as mode from audit_log where action='owner.dispute.assignment.v1' and data->>'mode'='automatic'");
    assert.equal(entries.length,2);
    assert.equal((await t.db.one<{status:string}>('select status from mod_cases where id=$1',[other]))?.status,'open');
  }finally{await t.close();}
});

test('automatic selection honors manual assignments, shift end and current permanent admin rights',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),worker=await t.login('+79991117771');
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[worker.id]);
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[worker.id]))!;
    const clock=(await t.db.one<{now:Date}>('select now() as now'))!.now.getTime();
    const policy={enabled:true,roster:{version:'test',staff:[{staffId:worker.id,shifts:[{startAt:clock-60000,endAt:clock+600000,capacity:1}]}]}};
    const make=async()=>(await t.db.one<{id:string}>("insert into mod_cases(kind,title) values('dispute','fixture') returning id"))!.id;
    const a=await make(),b=await make();
    await setDisputeAssignment(t.db,actor,a,{requestId:randomUUID(),generation:'0',expectedLastAssignmentId:null,assigneeId:worker.id});
    assert.equal((await autoAssignDispute(t.db,actor,b,policy)).status,'admin_queue');
    await t.db.query("update mod_cases set status='resolved' where id=$1",[a]);
    const expired={...policy,roster:{...policy.roster,staff:[{staffId:worker.id,shifts:[{startAt:clock-60000,endAt:clock-1000,capacity:1}]}]}};
    assert.equal((await autoAssignDispute(t.db,actor,b,expired)).status,'admin_queue');
    await assert.rejects(autoAssignDispute(t.db,outsider,b,policy),{status:403});
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[worker.id]);
    assert.equal((await autoAssignDispute(t.db,actor,b,policy)).status,'admin_queue');
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(autoAssignDispute(t.db,actor,b,policy),{status:403});
  }finally{await t.close();}
});
