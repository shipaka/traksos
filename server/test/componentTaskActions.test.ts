import test from 'node:test';
import assert from 'node:assert/strict';
import {validateComponentTaskOptions,selectedTaskAction} from '../src/domain/componentTaskOptions.ts';
import {projectComponentServiceTask,type ComponentTaskEvent} from '../src/domain/componentServiceTask.ts';
import {decodeTaskOptions,taskCommand,taskResultValid} from '../../web/src/screens/componentTaskActionsView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),vehicleId:id(2),componentId:id(3),installationEventId:id(4),policyRevisionId:id(5)};
const owner=id(6),mechanic=id(7),member=id(8);
const events:ComponentTaskEvent[]=[{kind:'opened',eventId:id(9),actorId:owner,atMs:10,plannedAtMs:null},
  {kind:'assigned',eventId:id(10),actorId:owner,atMs:20,assignee:{membershipId:member,userId:mechanic}}];
const task=projectComponentServiceTask(s,events,40),raw={audience:'mechanic',allowed:['accepted'],assignees:[],repairs:[]};
test('mechanic options only allow live assignee acceptance',()=>{
  const o=validateComponentTaskOptions(raw,s,task,mechanic,40);
  assert.throws(()=>validateComponentTaskOptions({...raw,allowed:['completed']},s,task,mechanic,40));
  assert.throws(()=>validateComponentTaskOptions(raw,s,task,owner,40));
  const decoded=decodeTaskOptions(o,{key:o.key,version:task.version,state:'assigned'},'mechanic')!;
  assert.ok(decoded);assert.equal(taskCommand(decoded,'completed','','','',id(11),40),null);
  assert.equal(taskCommand(decoded,'accepted','','','',id(11),40)?.expectedVersion,2);
});
test('owner can complete only with exact verified evidence choice',()=>{
  const repair={kind:'internal_repair' as const,repairId:id(12),confirmationRef:id(13),finishedAtMs:30,label:'Подтверждённая работа'};
  const o=validateComponentTaskOptions({audience:'owner',allowed:['completed'],assignees:[],repairs:[repair]},s,task,owner,40);
  assert.equal(selectedTaskAction(o,{kind:'completed',evidence:{...repair,finishedAtMs:31}}),false);
  assert.equal(selectedTaskAction(o,{kind:'completed',evidence:repair}),true);
  assert.equal(decodeTaskOptions(o,{key:o.key,version:1,state:'assigned'},'owner'),null);
});
test('result scope and version must agree with requested transition',()=>{
  const o=validateComponentTaskOptions(raw,s,task,mechanic,40),row={key:o.key,version:o.version,state:'assigned' as const};
  assert.equal(taskResultValid({key:o.key,version:3,state:'accepted',replayed:false},row,'accepted'),true);
  assert.equal(taskResultValid({key:o.key,version:3,state:'completed',replayed:false},row,'accepted'),false);
});
