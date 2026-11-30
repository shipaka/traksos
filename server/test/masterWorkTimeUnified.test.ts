import test from 'node:test';
import assert from 'node:assert/strict';
import { combineWorkEvidence, type ScopedOnsiteReport } from '../src/services/masterWorkTimeRead.ts';

const base=Date.UTC(2026,10,30), minute=60_000;
const t=(n:number)=>base+n*minute;
const period={fromMs:t(0),toMs:t(100)};
const actor='master';
const order=(id:string,depart:number,arrive:number)=>({
  orderId:id,status:'working',acceptedMs:t(depart-5),departMs:t(depart),
  arriveMs:t(arrive),terminalMs:null as number|null,
});
const events=(id:string,depart:number,arrive:number)=>[
  {orderId:id,id:'1',type:'accepted',actorId:actor,assignedId:actor,atMs:t(depart-5)},
  {orderId:id,id:'2',type:'depart',actorId:actor,assignedId:null,atMs:t(depart)},
  {orderId:id,id:'3',type:'arrive',actorId:actor,assignedId:null,atMs:t(arrive)},
];
const report=(orderId:string,phase:ScopedOnsiteReport['phase'],start:number,end:number,assignmentEventId='1'):ScopedOnsiteReport=>
  ({orderId,phase,startMs:t(start),endMs:t(end),assignmentEventId});

test('road and voluntary work share one sweep; waiting is not active time',()=>{
  const r=combineWorkEvidence(actor,period,[order('a',0,20)],events('a',0,20),[
    report('a','diagnosis',20,30),report('a','waiting_parts',30,50),
    report('a','repair',50,70),
  ],t(100));
  assert.equal(r.totals.phases.road.eventMs,20*minute);
  assert.equal(r.totals.phases.diagnosis.reportedMs,10*minute);
  assert.equal(r.totals.phases.repair.reportedMs,20*minute);
  assert.equal(r.totals.waitingMs,20*minute);
  assert.equal(r.totals.totalMs,50*minute);
  assert.equal(r.totals.observedMs,70*minute);
  assert.equal(r.totals.unclassifiedPeriodMs,30*minute);
  assert.deepEqual(r.onsiteCoverage,{arrivedOrders:1,ordersWithOnsiteReports:1,rejectedOnsiteReports:0});
});
test('waiting vs another job road overlaps are excluded from both',()=>{
  const r=combineWorkEvidence(actor,period,[order('a',0,10),order('b',30,50)],
    [...events('a',0,10),...events('b',30,50)],[
      report('a','waiting_parts',20,40),
    ],t(100));
  assert.equal(r.totals.conflictMs,10*minute);
  assert.equal(r.totals.waitingMs,10*minute);
  assert.equal(r.totals.phases.road.totalMs,20*minute);
  assert.equal(r.totals.observedMs,30*minute);
  assert.equal(r.totals.unclassifiedPeriodMs,60*minute);
});
test('old assignment, prearrival, future and after terminal reports rejected',()=>{
  const o={...order('a',0,20),terminalMs:t(60)};
  const r=combineWorkEvidence(actor,period,[o],events('a',0,20),[
    report('a','repair',20,30,'9'),report('a','repair',10,30),
    report('a','repair',40,70),report('a','repair',60,90),
  ],t(80));
  assert.equal(r.onsiteCoverage.rejectedOnsiteReports,4);
  assert.equal(r.onsiteCoverage.ordersWithOnsiteReports,0);
  assert.equal(r.totals.phases.repair.expectedOrders,0);
  assert.equal(r.totals.phases.repair.totalMs,0);
});
test('road outside period omitted; optional unreported phases not treated as required',()=>{
  const r=combineWorkEvidence(actor,period,[order('a',-30,-10)],events('a',-30,-10),[
    report('a','diagnosis',-5,10),
  ],t(100));
  assert.equal(r.totals.phases.road.expectedOrders,0);
  assert.equal(r.totals.phases.diagnosis.totalMs,10*minute);
  assert.equal(r.totals.phases.repair.expectedOrders,0);
  assert.equal(r.totals.phases.waiting_parts.expectedOrders,0);
});
test('without verified arrival no private onsite interval enters totals',()=>{
  const r=combineWorkEvidence(actor,period,[order('a',0,20)],events('a',0,20).slice(0,-1),[
    report('a','diagnosis',20,30),
  ],t(100));
  assert.equal(r.onsiteCoverage.rejectedOnsiteReports,1);
  assert.equal(r.onsiteCoverage.arrivedOrders,0);
  assert.equal(r.totals.totalMs,0);
  assert.equal(r.totals.phases.road.ordersWithoutUsableEvidence,1);
});
