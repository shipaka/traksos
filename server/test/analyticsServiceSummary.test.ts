import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeServiceChains, type ServiceChain} from '../src/domain/analyticsServiceSummary.ts';

const chain=(chainId:string,sessionId:string,serviceId:string,evidence:ServiceChain['evidence']):ServiceChain=>({chainId,sessionId,serviceId,evidence});
test('multiple categories do not all become confirmed orders',()=>{
  const rows=summarizeServiceChains([
    chain('1','a','electric',{clicked:true}),
    chain('2','a','tow',{verified:{order:'submitted'}}),
    chain('3','a','tow',{viewed:true}),
  ]);
  assert.equal(rows[0].serviceId,'electric');
  assert.equal(rows[0].confirmedDemandChains,0);
  assert.equal(rows[1].confirmedDemandChains,1);
  assert.equal(rows[1].uniqueSessions,1);
  assert.equal(rows[1].observedChains,2);
  assert.deepEqual(rows[1].stages,{view:1,interest:0,search:0,probable_request:0,submitted:1,assigned:0,completed:0});
});
test('distinguish observed zero, inactivity, filter error and verified unserved call',()=>{
  const [row]=summarizeServiceChains([
    chain('1','a','electric',{searchStarted:true,inactiveAfterWindow:true,verified:{searchResult:{count:0,cause:'filter_mismatch'}}}),
    chain('2','b','electric',{callAttempted:true,timing:'urgent',verified:{attemptAvailability:{cause:'busy'}}}),
    chain('3','c','electric',{callAttempted:true,verified:{attemptAvailability:{cause:'api_error'}}}),
    chain('4','d','electric',{searchStarted:true,verified:{searchResult:{count:0,cause:'unknown'}}}),
  ]);
  assert.equal(row.zeroResultChains,2);
  assert.equal(row.zeroResultCauses.filter_mismatch,1);
  assert.equal(row.zeroResultCauses.unknown,1);
  assert.equal(row.inactiveAfterSearchChains,1);
  assert.equal(row.verifiedUnservedAttemptChains,1);
  assert.equal(row.unservedCauses.busy,1);
  assert.equal(row.confirmedDemandChains,0);
  assert.equal(row.timing.urgent,1);
  assert.equal(row.timing.unknown,3);
});
test('cancelled and completed chains are not conflated',()=>{
  const [row]=summarizeServiceChains([
    chain('1','a','sto',{verified:{order:'cancelled'}}),
    chain('2','a','sto',{verified:{order:'completed'},timing:'scheduled'}),
    chain('3','b','sto',{verified:{order:'assigned'}}),
  ]);
  assert.equal(row.confirmedDemandChains,3);
  assert.equal(row.cancelledChains,1);
  assert.equal(row.stages.completed,1);
  assert.equal(row.stages.assigned,1);
  assert.equal(row.uniqueSessions,2);
});
test('reject duplicated normalized keys instead of silently inflating demand',()=>{
  const a=chain('1','a','electric',{clicked:true});
  assert.throws(()=>summarizeServiceChains([a,a]),/Duplicate/);
  assert.throws(()=>summarizeServiceChains([a,chain('1','a','tow',{clicked:true})]),/Duplicate/);
  assert.throws(()=>summarizeServiceChains([chain('','a','tow',{clicked:true})]),/Missing/);
});
test('no observations produce no rows; opaque keys never appear in output',()=>{
  assert.deepEqual(summarizeServiceChains([]),[]);
  assert.deepEqual(summarizeServiceChains([chain('1','a','tow',{})]),[]);
  const rows=summarizeServiceChains([chain('private-chain-key','private-session-key','tow',{viewed:true})]);
  assert.doesNotMatch(JSON.stringify(rows),/private-(chain|session)-key/);
});
