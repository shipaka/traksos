import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {taskCommand,proposeTask,advanceTask,TaskError,type TaskAccess} from '../src/domain/fleetTechnicalTask.ts';

const org=randomUUID(),vehicle=randomUUID(),ownerId=randomUUID(),mechanicId=randomUUID(),assignment=randomUUID();
const owner:TaskAccess={actorId:ownerId,organizationId:org,vehicleId:vehicle,role:'owner',actorAssignment:null,
  canPropose:true,canDecide:true,canExecute:false,canReassign:true,targetAssignment:assignment};
const mechanic:TaskAccess={...owner,actorId:mechanicId,role:'mechanic',actorAssignment:assignment,
  canDecide:false,canExecute:true,canReassign:false};
const at='2026-12-01T10:00:00Z';
const command=taskCommand.parse({kind:'propose',sheetId:randomUUID(),sourceRevision:1,defectId:'d1',
  work:'Проверить герметичность',dueOn:'2026-12-05',assignment});
const error=(code:string)=>(e:unknown)=>e instanceof TaskError&&e.code===code;
test('technical task needs explicit approval, assigned mechanic report and separate owner close',()=>{
  const first=proposeTask(randomUUID(),command,mechanic,at);
  const act=(item:typeof first,kind:string,a:TaskAccess)=>advanceTask(item,item.revision,taskCommand.parse({kind,note:'Запись'}),a,at);
  assert.throws(()=>act(first,'start',mechanic),error('invalid_transition'));
  assert.throws(()=>act(first,'approve',mechanic),error('forbidden'));
  const approved=act(first,'approve',owner);
  assert.throws(()=>act(approved,'start',{...mechanic,actorAssignment:randomUUID()}),error('forbidden'));
  assert.throws(()=>act(approved,'start',owner),error('forbidden'));
  const active=act(approved,'start',mechanic);
  assert.throws(()=>act(active,'close',owner),error('invalid_transition'));
  const reported=act(active,'report',mechanic),closed=act(reported,'close',owner);
  assert.deepEqual([first,approved,active,reported,closed].map(x=>x.status),
    ['proposed','approved','in_progress','reported','closed']);
  assert.equal(closed.createdBy,mechanicId);
  assert.equal(reported.changedBy,mechanicId);
  assert.equal(closed.changedBy,ownerId);
  assert.equal(closed.sourceSheetId,first.sourceSheetId);
  assert.throws(()=>act(closed,'report',mechanic),error('invalid_transition'));
});
test('reassignment preserves work and history, blocks former mechanic and stale commands',()=>{
  const first=proposeTask(randomUUID(),command,owner,at);
  const approved=advanceTask(first,1,taskCommand.parse({kind:'approve',note:'Согласовано'}),owner,at);
  const active=advanceTask(approved,2,taskCommand.parse({kind:'start',note:'Начато'}),mechanic,at);
  const newScope=randomUUID();
  const cmd=taskCommand.parse({kind:'reassign',assignment:newScope,note:'Передача другому сотруднику'});
  assert.throws(()=>advanceTask(active,3,cmd,owner,at),error('forbidden'));
  const next=advanceTask(active,3,cmd,{...owner,targetAssignment:newScope},at);
  assert.equal(next.status,'in_progress');assert.equal(next.assignment,newScope);
  assert.equal(active.assignment,assignment);assert.equal(next.work,active.work);
  const report=taskCommand.parse({kind:'report',note:'Отчёт'});
  assert.throws(()=>advanceTask(next,3,report,mechanic,at),error('stale_revision'));
  assert.throws(()=>advanceTask(next,4,report,mechanic,at),error('forbidden'));
  assert.throws(()=>advanceTask(next,4,report,{...mechanic,organizationId:randomUUID(),actorAssignment:newScope},at),error('forbidden'));
  assert.equal(advanceTask(next,4,report,{...mechanic,actorAssignment:newScope},at).status,'reported');
  assert.throws(()=>proposeTask(randomUUID(),command,{...mechanic,canPropose:false},at),error('forbidden'));
  assert.throws(()=>taskCommand.parse({...command,dueOn:'2026-02-31'}));
  assert.throws(()=>taskCommand.parse({...command,price:1000}));
});
