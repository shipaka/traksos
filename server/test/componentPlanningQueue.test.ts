import test from 'node:test';
import assert from 'node:assert/strict';
import {projectComponentServiceTask,type ComponentTaskEvent} from '../src/domain/componentServiceTask.ts';
import {buildComponentPlanningQueue,type PlanningInput} from '../src/domain/componentPlanningQueue.ts';
import {decodeComponentPlanning} from '../../web/src/screens/componentPlanningView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),vehicle=id(2),actor=id(3),membership=id(4),owner=id(5);
const scope={organizationId:org,vehicleId:vehicle,componentId:id(6),installationEventId:id(7),policyRevisionId:id(8)};
const open:ComponentTaskEvent={kind:'opened',eventId:id(9),actorId:owner,atMs:10,plannedAtMs:30};
const assigned:ComponentTaskEvent={kind:'assigned',eventId:id(10),actorId:owner,atMs:20,assignee:{userId:actor,membershipId:membership}};
const task=projectComponentServiceTask(scope,[open,assigned],40);
const unassigned=projectComponentServiceTask({...scope,componentId:id(11)},[open],40);
const input:PlanningInput={organizationId:org,audience:'mechanic',actorId:actor,membershipId:membership,asOfMs:40,
  vehicles:[{vehicleId:vehicle,label:'Тягач'}],complete:true,items:[{task,componentLabel:'Шина'},{task:unassigned,componentLabel:'АКБ'}]};
test('mechanic only sees exact current assignee and membership; owner sees unassigned',()=>{
  const r=buildComponentPlanningQueue(input);
  assert.equal(r.observedOpen,1);assert.equal(r.observedOverdue,1);assert.equal(r.observedUnassigned,0);
  assert.equal(buildComponentPlanningQueue({...input,membershipId:id(12)}).observedOpen,0);
  const a=buildComponentPlanningQueue({...input,audience:'owner'});
  assert.equal(a.observedOpen,2);assert.equal(a.observedUnassigned,1);
});
test('reject cross-vehicle and duplicated tasks; preserve incomplete status',()=>{
  assert.throws(()=>buildComponentPlanningQueue({...input,vehicles:[]}),/invalid_component_planning_snapshot/);
  assert.throws(()=>buildComponentPlanningQueue({...input,items:[input.items[0],input.items[0]]}),/invalid_component_planning_snapshot/);
  assert.equal(buildComponentPlanningQueue({...input,complete:false}).complete,false);
});
test('decoder validates scope, counts and exact key and does not expose employee IDs',()=>{
  const req={organizationId:org,audience:'mechanic' as const,period:null};
  const r=buildComponentPlanningQueue(input);
  assert.ok(decodeComponentPlanning(r,req,40));
  assert.equal(decodeComponentPlanning({...r,observedUnassigned:1},req,40),null);
  assert.equal(decodeComponentPlanning({...r,queue:[{...r.queue[0],key:'fake'}]},req,40),null);
  assert.equal(decodeComponentPlanning(r,req,41),null);
  assert.equal(JSON.stringify(r).includes(membership),false);
  assert.equal(JSON.stringify(r).includes(actor),false);
});
