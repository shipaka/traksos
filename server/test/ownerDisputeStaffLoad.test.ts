import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {projectStaffLoad,validateStaffRoster,type StaffRoster} from '../src/domain/ownerDisputeStaffLoad.ts';
import {readDisputeStaffLoad} from '../src/services/ownerDisputeStaffLoadRead.ts';
import {setDisputeAssignment} from '../src/services/ownerDisputeAssignment.ts';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const roster:StaffRoster={version:'test',staff:[
  {staffId:id(1),shifts:[{startAt:0,endAt:1000,capacity:4}]},
  {staffId:id(2),shifts:[{startAt:0,endAt:1000,capacity:10}]},
  {staffId:id(3),shifts:[{startAt:1000,endAt:2000,capacity:5}]},
]};
test('recommendation uses capacity-normalized load and exclusive shift end',()=>{
  const evidence=[{staffId:id(1),eligible:true,openDisputes:2},{staffId:id(2),eligible:true,openDisputes:3},{staffId:id(3),eligible:true,openDisputes:0}];
  assert.equal(projectStaffLoad(roster,evidence,999).recommendedStaffId,id(2));
  assert.equal(projectStaffLoad(roster,evidence,1000).recommendedStaffId,id(3));
});
test('unknown, ineligible and at-capacity never become candidates',()=>{
  const result=projectStaffLoad(roster,[{staffId:id(1),eligible:true,openDisputes:4},{staffId:id(2),eligible:false,openDisputes:null}],500);
  assert.equal(result.coverage,'partial');
  assert.equal(result.recommendedStaffId,null);assert.equal(result.routing,'admin_queue');
  assert.throws(()=>projectStaffLoad(roster,[{staffId:id(9),eligible:true,openDisputes:0}],500));
});
test('overlapping shifts and duplicate staff rejected; tie-break is deterministic',()=>{
  assert.throws(()=>validateStaffRoster({...roster,staff:[roster.staff[0],roster.staff[0]]}));
  assert.throws(()=>validateStaffRoster({...roster,staff:[{staffId:id(1),shifts:[{startAt:0,endAt:100,capacity:1},{startAt:99,endAt:200,capacity:1}]}]}));
  const result=projectStaffLoad(roster,[{staffId:id(1),eligible:true,openDisputes:0},{staffId:id(2),eligible:true,openDisputes:0}],500);
  assert.equal(result.recommendedStaffId,id(1));
});
test('PG load counts only effective open assignments and excludes revoked staff',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),worker=await t.login('+79991117771');
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[worker.id]);
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[worker.id]))!;
    const clock=(await t.db.one<{now:Date}>('select now() as now'))!.now.getTime();
    const config={version:'test',staff:[admin.id,worker.id].map(staffId=>({staffId,shifts:[{startAt:clock-60000,endAt:clock+600000,capacity:2}]}))};
    const c=(await t.db.one<{id:string}>("insert into mod_cases(kind,title) values('dispute','fixture') returning id"))!;
    await setDisputeAssignment(t.db,actor,c.id,{requestId:randomUUID(),generation:'0',expectedLastAssignmentId:null,assigneeId:worker.id});
    assert.equal((await readDisputeStaffLoad(t.db,actor)).coverage,'unavailable');
    const before=await readDisputeStaffLoad(t.db,actor,config);
    assert.equal(before.items.find(x=>x.staffId===worker.id)?.openDisputes,1);
    assert.equal(before.recommendedStaffId,admin.id);
    await t.db.query("update mod_cases set status='resolved' where id=$1",[c.id]);
    assert.equal((await readDisputeStaffLoad(t.db,actor,config)).items.find(x=>x.staffId===worker.id)?.openDisputes,0);
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[worker.id]);
    assert.equal((await readDisputeStaffLoad(t.db,actor,config)).items.find(x=>x.staffId===worker.id)?.status,'ineligible');
    await assert.rejects(readDisputeStaffLoad(t.db,outsider,config),{status:403});
  }finally{await t.close();}
});
