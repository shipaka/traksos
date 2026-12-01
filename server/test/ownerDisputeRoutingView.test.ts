import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeRoutingState,decodeRoutingLoad,routingCommand,decodeRoutingResult} from '../../web/src/screens/ownerDisputeRoutingView.ts';
const caseId='11111111-1111-4111-8111-111111111111',staffId='22222222-2222-4222-8222-222222222222';
const state={caseId,generation:'0',latestAssignmentId:null,action:'first',sourceStatus:'open',assignmentMode:'none'};
test('first and handoff requests carry generation, event and no chosen staff',()=>{
  assert.deepEqual(routingCommand(decodeRoutingState(state,caseId)),{action:'first',generation:'0'});
  const next=decodeRoutingState({...state,latestAssignmentId:'12',action:'handoff',assignmentMode:'automatic'},caseId);
  assert.deepEqual(routingCommand(next),{action:'handoff',generation:'0',expectedLastAssignmentId:'12'});
  assert.equal(routingCommand(decodeRoutingState({...state,action:'none',latestAssignmentId:'12',assignmentMode:'manual'},caseId)),null);
});
test('refuse wrong case, manual handoff and resolved mutation',()=>{
  for(const x of [{...state,caseId:staffId},{...state,action:'handoff',latestAssignmentId:'12',assignmentMode:'manual'},{...state,sourceStatus:'resolved'}])
    assert.throws(()=>decodeRoutingState(x,caseId));
});
test('load validation rejects fake recommendation and over-capacity candidate',()=>{
  const item={staffId,status:'candidate',openDisputes:1,capacity:2,shiftEndAt:3000};
  const load={coverage:'configured_roster_only',asOf:1000,rosterVersion:'test',items:[item],recommendedStaffId:staffId};
  assert.equal(decodeRoutingLoad(load).recommendedStaffId,staffId);
  assert.throws(()=>decodeRoutingLoad({...load,items:[{...item,openDisputes:2}]}));
  assert.throws(()=>decodeRoutingLoad({...load,items:[item,item]}));
  assert.throws(()=>decodeRoutingLoad({...load,recommendedStaffId:caseId}));
  assert.match(decodeRoutingResult({status:'assignment_changed'}),/Обновите/);
  assert.throws(()=>decodeRoutingResult({status:'fake'}));
});
