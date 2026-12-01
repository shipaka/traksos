import test from 'node:test';
import assert from 'node:assert/strict';
import {projectComponentServiceTask,type ComponentTaskAction,type ComponentTaskEvent} from '../src/domain/componentServiceTask.ts';
import {ComponentServiceTaskStore,decodeComponentTaskEvents} from '../src/services/componentServiceTaskStore.ts';
import type {Db} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),vehicleId:id(2),componentId:id(3),installationEventId:id(4),policyRevisionId:id(5)};
const owner=id(6),mechanic=id(7),second=id(8);
const assignee={membershipId:id(9),userId:mechanic};
const event=(n:number,action:ComponentTaskAction,actorId=owner):ComponentTaskEvent=>({...action,eventId:id(100+n),actorId,atMs:n*10});
const opened=event(1,{kind:'opened',plannedAtMs:100});
const assigned=event(2,{kind:'assigned',assignee});
const accepted=event(3,{kind:'accepted'},mechanic);
const project=(events:ComponentTaskEvent[])=>projectComponentServiceTask(scope,events,200);
test('assigned mechanic accepts but does not confirm actual maintenance',()=>{
  const r=project([opened,assigned,accepted]);
  assert.equal(r.state,'accepted');assert.equal(r.completed,null);assert.equal(r.overdue,true);
  assert.throws(()=>project([opened,assigned,event(3,{kind:'accepted'},second)]),/component_task_acceptance_forbidden/);
});
test('reassignment resets acceptance; old mechanic cannot accept',()=>{
  const moved=event(4,{kind:'assigned',assignee:{membershipId:id(10),userId:second}});
  const r=project([opened,assigned,accepted,moved]);
  assert.equal(r.state,'assigned');assert.equal(r.acceptedAtMs,null);
  assert.throws(()=>project([opened,assigned,accepted,moved,event(5,{kind:'accepted'},mechanic)]),/component_task_acceptance_forbidden/);
  assert.equal(project([opened,assigned,accepted,moved,event(5,{kind:'accepted'},second)]).state,'accepted');
});
test('unassignment and rescheduling retain task without automatic cancellation',()=>{
  const r=project([opened,assigned,accepted,event(4,{kind:'unassigned',reason:'Передача работ'}),
    event(5,{kind:'rescheduled',plannedAtMs:300})]);
  assert.equal(r.state,'planned');assert.equal(r.assignee,null);assert.equal(r.overdue,false);
});
test('completion requires explicit confirmed repair reference, not acceptance or an old repair',()=>{
  const evidence={kind:'internal_repair' as const,repairId:id(11),confirmationRef:id(12),finishedAtMs:35};
  const r=project([opened,assigned,accepted,event(4,{kind:'completed',evidence})]);
  assert.equal(r.state,'completed');assert.equal(r.policyReset,false);assert.equal(r.financialOperationCreated,false);
  assert.throws(()=>project([opened,event(4,{kind:'completed',evidence:{...evidence,finishedAtMs:5}})]),/component_task_confirmation_required/);
  assert.throws(()=>project([opened,assigned,accepted,event(4,{kind:'completed',evidence}),event(5,{kind:'cancelled',reason:'no'})]),/component_task_terminal/);
});
test('immutable sequence, exact event IDs and bounded plan validation',()=>{
  assert.throws(()=>project([opened,opened]),/invalid_component_task_event/);
  assert.throws(()=>project([event(1,{kind:'opened',plannedAtMs:5})]),/invalid_component_task_plan/);
  assert.throws(()=>decodeComponentTaskEvents([{sequence:2,event_id:id(1),actor_id:owner,at_ms:10,payload:{kind:'opened',plannedAtMs:null}}]),{status:409});
});
test('unconfigured store cannot grant access or write task',async()=>{
  const actor:AuthUser={id:owner,phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const store=new ComponentServiceTaskStore({driver:'pg'} as Db);
  await assert.rejects(store.read(actor,scope),{status:403});
  await assert.rejects(store.append(actor,scope,{eventId:id(100),expectedVersion:0,action:{kind:'opened',plannedAtMs:null}}),{status:403});
});
