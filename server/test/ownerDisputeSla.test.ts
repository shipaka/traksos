import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateDisputeSla,validateDisputeSlaPolicy,type DisputeSlaPolicy} from '../src/domain/ownerDisputeSla.ts';
import {readDisputeSla} from '../src/services/ownerDisputeSlaRead.ts';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
const id='11111111-1111-4111-8111-111111111111',recipient='22222222-2222-4222-8222-222222222222';
const rule={dueAfterMs:1000,remindBeforeMs:200,escalateAfterMs:500,unassignedAfterMs:100};
const policy:DisputeSlaPolicy={version:'synthetic-test',rules:{1:rule,2:{...rule,dueAfterMs:2000},3:{...rule,dueAfterMs:3000}}};
const input={caseId:id,generation:'0',priority:1,openedAt:1000,effectiveAssigneeId:recipient};
test('SLA threshold boundaries and no duplicate condition key on reassignment',()=>{
  const at=(asOf:number)=>evaluateDisputeSla(input,policy,asOf);
  assert.deepEqual(at(1799).signals,[]);
  assert.equal(at(1800).signals[0].kind,'reminder');
  assert.equal(at(2000).signals[0].kind,'overdue');
  assert.equal(at(2500).signals[0].kind,'escalation');
  assert.equal(at(2500).signals[0].key,evaluateDisputeSla({...input,effectiveAssigneeId:id},policy,2600).signals[0].key);
  assert.notEqual(at(2500).signals[0].key,evaluateDisputeSla({...input,generation:'2'},policy,2600).signals[0].key);
  assert.equal(evaluateDisputeSla({...input,priority:2},policy,2000).overdue,false);
});
test('unassigned flag independent of deadline and invalid policy rejected',()=>{
  assert.equal(evaluateDisputeSla({...input,effectiveAssigneeId:null},policy,1100).signals[0].kind,'unassigned');
  assert.throws(()=>validateDisputeSlaPolicy({...policy,rules:{...policy.rules,1:{...rule,dueAfterMs:0}}}));
  assert.throws(()=>evaluateDisputeSla({...input,openedAt:2000},policy,1000));
});
test('SLA reads only open disputes, restarts on reopen, ignores assignment time and rejects stale admin ACL',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117771');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[client.id]))!;
    const c=(await t.db.one<{id:string}>("insert into mod_cases(kind,title,priority,created_at) values('dispute','fixture',1,now()-interval '10 minutes') returning id"))!;
    assert.equal((await readDisputeSla(t.db,actor)).coverage,'unavailable');
    const initial=await readDisputeSla(t.db,actor,policy);
    assert.equal(initial.items.length,1);assert.equal(initial.items[0].overdue,true);
    assert.ok(initial.items[0].signals.some(s=>s.kind==='unassigned'));
    await t.db.query("insert into audit_log(actor_id,action,target,data) values($1,'owner.dispute.assignment.v1',$2,$3)",[admin.id,c.id,{generation:'0',assigneeId:admin.id}]);
    const assigned=await readDisputeSla(t.db,actor,policy);
    assert.equal(assigned.items[0].dueAt,initial.items[0].dueAt);
    assert.equal(assigned.items[0].effectiveAssigneeId,admin.id);
    await t.db.query("update mod_cases set status='resolved' where id=$1",[c.id]);
    assert.equal((await readDisputeSla(t.db,actor,policy)).items.length,0);
    await t.db.tx(async q=>{
      await q.query("update mod_cases set status='open' where id=$1",[c.id]);
      await q.query("insert into audit_log(actor_id,action,target,data) values($1,'mod.reopen',$2,'{}')",[admin.id,c.id]);
    });
    const reopened=await readDisputeSla(t.db,actor,policy);
    assert.notEqual(reopened.items[0].generation,'0');
    assert.ok(reopened.items[0].dueAt>initial.items[0].dueAt);
    assert.equal(reopened.items[0].effectiveAssigneeId,null);
    await assert.rejects(readDisputeSla(t.db,outsider,policy),{status:403});
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(readDisputeSla(t.db,actor,policy),{status:403});
  }finally{await t.close();}
});
