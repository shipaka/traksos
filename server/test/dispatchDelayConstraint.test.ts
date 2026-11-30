import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankCandidates, type Candidate, type DispatchOrder, type RankOptions } from '../src/domain/dispatch.ts';
import { emptyWaveConstraints, readWaveEvidence } from '../src/domain/dispatchDelayConstraint.ts';
import { customerDelayNotice } from '../../web/src/orderDelayView.ts';

const order: DispatchOrder = { service:'electric',brand:'MAN',lat:59.93,lng:30.3,group_trip:false };
const options: RankOptions = { radiusKm:10,maxCandidates:5,cashDebtLimit:0,now:new Date('2026-11-30T12:00:00Z') };
const worker: Candidate = {
  user_id:'worker',kind:'master',specialties:['electric'],brands:{MAN:'good'},is_priority:false,
  paused:false,line_status:'online',verification:'approved',lat:59.94,lng:30.31,
  rating:5,accepts_group:true,user_status:'active',cash_debt:0,
};
const reasons=(list:Candidate[],o=order,p=options)=>emptyWaveConstraints(o,list,p,rankCandidates(o,list,p));

test('empty wave: availability and radius are independently demonstrated against canonical ranking',()=>{
  assert.deepEqual(reasons([{...worker,line_status:'offline'}]),['availability']);
  assert.deepEqual(reasons([{...worker,lat:60.5}]),['distance']);
  assert.deepEqual(reasons([{...worker,line_status:'offline',lat:60.5}]),[]);
  assert.deepEqual(reasons([{...worker,line_status:'offline'},{...worker,user_id:'far',lat:60.5}]),['availability','distance']);
  assert.deepEqual(reasons([worker]),[]);
});
test('unknown GPS, unsuitable workers and exclusions never become confirmed causes',()=>{
  assert.deepEqual(reasons([{...worker,lat:null,lng:null,line_status:'offline'}]),[]);
  assert.deepEqual(reasons([{...worker,specialties:['diag'],line_status:'offline'}]),[]);
  assert.deepEqual(reasons([{...worker,brands:{MAN:'refuse'},lat:60.5}]),[]);
  assert.deepEqual(reasons([{...worker,line_status:'offline'}],order,{...options,exclude:new Set(['worker'])}),[]);
  assert.deepEqual(reasons([{...worker,line_status:'offline'}],{...order,service:'consult'}),[]);
  assert.deepEqual(reasons([{...worker,line_status:'offline'}],order,{...options,maxCandidates:0}),[]);
});
test('proof never modifies canonical input or passes counterfactual candidates to dispatch',()=>{
  const list=[{...worker,paused:true,extras:{vacation:true}}];
  const snapshot=structuredClone(list);
  const actual=rankCandidates(order,list,options);
  assert.deepEqual(actual,[]);
  assert.deepEqual(emptyWaveConstraints(order,list,options,actual),['availability']);
  assert.deepEqual(list,snapshot);
  assert.deepEqual(actual,[]);
});
const current={orderId:'order',attemptStartedAtMs:1000,nowMs:2000,untilMs:5000,wave:2,activeInvitations:false};
const data={candidates:0,wave:2,delayConstraint:{attemptStartedAtMs:1000,observedAtMs:1500,untilMs:5000,wave:2,reasons:['availability','distance']}};
test('wave evidence only survives its exact attempt, wave, deadline and empty active selection',()=>{
  const result=readWaveEvidence(data,current);
  assert.equal(result?.validForMs,3000);
  assert.deepEqual(result?.observations.map(x=>x.reason),['availability','distance']);
  assert.equal(readWaveEvidence(data,{...current,wave:3}),null);
  assert.equal(readWaveEvidence(data,{...current,attemptStartedAtMs:1100}),null);
  assert.equal(readWaveEvidence(data,{...current,untilMs:5001}),null);
  assert.equal(readWaveEvidence(data,{...current,nowMs:5000}),null);
  assert.equal(readWaveEvidence(data,{...current,activeInvitations:true}),null);
  assert.equal(readWaveEvidence({...data,candidates:1},current),null);
  assert.equal(readWaveEvidence({...data,delayConstraint:{...data.delayConstraint,reasons:['road_conditions']}},current),null);
});
test('customer copy is historical wave-specific and rejects invented codes and unbounded expiry',()=>{
  const value={trigger:'search_constraints',validForMs:3000,advisory:{phase:'search',state:'confirmed',reasons:['distance']}};
  const notice=customerDelayNotice(value,'searching','electric');
  assert.equal(notice?.validForMs,3000);
  assert.ok(notice?.details[0].includes('При отборе'));
  assert.equal(customerDelayNotice(value,'accepted','electric'),null);
  assert.equal(customerDelayNotice(value,'searching','consult'),null);
  assert.equal(customerDelayNotice({...value,validForMs:900001},'searching','electric'),null);
  assert.equal(customerDelayNotice({...value,advisory:{...value.advisory,reasons:['road_conditions']}},'searching','electric'),null);
});
