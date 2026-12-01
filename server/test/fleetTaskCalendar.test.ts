import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {taskCalendarAt,taskDeadline,projectMechanicTask,validateTaskDay} from '../src/domain/fleetTaskCalendar.ts';
import type {TaskRevision} from '../src/domain/fleetTechnicalTask.ts';
import {FleetTechnicalTasks,type TechnicalTaskAuthorizer} from '../src/services/fleetTechnicalTasks.ts';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';

test('calendar is organization-local and distinguishes unresolved decisions from overdue active work',()=>{
  const now=new Date('2026-12-01T22:30:00Z');
  assert.equal(taskCalendarAt(now,'Europe/Moscow').today,'2026-12-02');
  assert.equal(taskCalendarAt(now,'UTC').today,'2026-12-01');
  assert.throws(()=>taskCalendarAt(now,'Invalid/Zone'));
  assert.throws(()=>validateTaskDay('2026-02-31'));
  for(const [status,dueOn,expected] of [
    ['proposed','2026-11-30','awaiting_decision'],['approved','2026-12-01','overdue'],
    ['in_progress','2026-12-02','due_today'],['in_progress','2026-12-03','scheduled'],
    ['approved',null,'no_date'],['reported','2026-11-30','reported'],
    ['closed','2026-11-30','closed'],['rejected',null,'closed'],
  ] as const)assert.equal(taskDeadline({status,dueOn},'2026-12-02'),expected);
});
test('projection strips actor/assignment/decision notes and inspection reference',()=>{
  const row:TaskRevision={taskId:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
    sourceSheetId:randomUUID(),sourceRevision:1,sourceDefectId:'d',work:'Проверить герметичность',
    dueOn:null,assignment:randomUUID(),revision:2,status:'approved',createdBy:randomUUID(),
    changedBy:randomUUID(),changedAt:'2026-12-01T10:00:00Z',event:'approve',eventNote:'private'};
  assert.deepEqual(Object.keys(projectMechanicTask(row,'2026-12-01')).sort(),
    ['taskId','revision','work','status','dueOn','changedAt','deadline'].sort());
});
test('mechanic page validates capability, scope and calendar before querying; parameters are scoped',async()=>{
  const actor:AuthUser={id:randomUUID(),roles:['driver'],status:'active',owner_id:null,phone:'',name:null};
  const org=randomUUID(),vehicle=randomUUID(),assignment=randomUUID();
  let allowed=false,queried=false;
  const q={async query(sql:string,params:unknown[]){
    queried=true;assert.ok(sql.includes('order by revision desc limit 1'));
    assert.deepEqual(params,[org,vehicle,assignment,'2026-12-02','overdue',null,null]);return [];
  }} as unknown as Queryable;
  const acl:TechnicalTaskAuthorizer={async withAccess(s,w,target,run){
    assert.equal(w,false);assert.equal(target,undefined);
    return run(q,{actorId:s.actor.id,organizationId:s.organizationId,vehicleId:s.vehicleId,
      legacyOwnerId:randomUUID(),role:'mechanic',actorAssignment:assignment,targetAssignment:null,
      canRead:allowed,canPropose:false,canDecide:false,canExecute:false,canReassign:false});
  }};
  const svc=new FleetTechnicalTasks(acl,()=>new Date('2026-12-01T22:30:00Z'));
  const tz=async()=> 'Europe/Moscow';
  await assert.rejects(svc.mechanicPage(actor,org,vehicle,{filter:'overdue'},tz));
  assert.equal(queried,false);allowed=true;
  await assert.rejects(svc.mechanicPage(actor,org,vehicle,{filter:'overdue'},async()=>null));
  assert.equal(queried,false);
  const result=await svc.mechanicPage(actor,org,vehicle,{filter:'overdue'},tz);
  assert.equal(result.today,'2026-12-02');assert.deepEqual(result.items,[]);assert.equal(queried,true);
});
