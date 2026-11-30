import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeMasterWorkTime, type WorkObservation, type WorkOrderScope } from '../src/services/masterWorkTime.ts';

const minute = 60_000;
const t = (m: number) => m * minute;
const order = (orderId: string, expectedPhases: WorkOrderScope['expectedPhases']): WorkOrderScope =>
  ({ orderId, expectedPhases });
const obs = (orderId: string, phase: WorkObservation['phase'], start: number | null,
  end: number | null, evidence: WorkObservation['evidence'] = 'confirmed_event'): WorkObservation =>
  ({orderId, phase, startMs: start === null ? null : t(start),
    endMs: end === null ? null : t(end), evidence});
const report = (orders: WorkOrderScope[], observations: WorkObservation[]) =>
  summarizeMasterWorkTime({fromMs: t(0), toMs: t(100), orders, observations});

test('clips period, unions repeated evidence, separates event and self-report time', () => {
  const r = report([order('a',['road','diagnosis','repair'])], [
    obs('a','road',-10,20), obs('a','road',-10,20),
    obs('a','road',10,30,'master_report'),
    obs('a','diagnosis',30,40,'master_report'),
    obs('a','repair',40,110),
  ]);
  assert.equal(r.phases.road.eventMs,t(20));
  assert.equal(r.phases.road.reportedMs,t(10));
  assert.equal(r.phases.diagnosis.reportedMs,t(10));
  assert.equal(r.phases.repair.eventMs,t(60));
  assert.equal(r.totalMs,t(100));
  assert.equal(r.conflictMs,0);
  assert.equal(r.usableOrderPhases,3);
  assert.equal(r.unclassifiedPeriodMs,0);
});

test('conflicts between jobs and phases excluded once, adjacent intervals remain valid', () => {
  const r = report([order('a',['road','repair']),order('b',['diagnosis'])], [
    obs('a','road',0,30),obs('a','repair',20,40),
    obs('b','diagnosis',25,35),obs('b','diagnosis',40,50),
  ]);
  assert.equal(r.conflictMs,t(15));
  assert.equal(r.phases.road.totalMs,t(20));
  assert.equal(r.phases.repair.totalMs,t(5));
  assert.equal(r.phases.diagnosis.totalMs,t(10));
  assert.equal(r.totalMs,t(35));
  assert.equal(r.unclassifiedPeriodMs,t(50));
});

test('unknown, estimate, missing boundaries and out-of-period evidence are distinct', () => {
  const r = report([order('a',['road','diagnosis','repair']),order('consult',[])], [
    obs('a','road',null,20),obs('a','diagnosis',10,30,'estimate'),
    obs('a','repair',100,110),obs('a','repair',0,10,'unknown'),
    obs('a','road',30,20),
  ]);
  assert.equal(r.incompleteObservations,3);
  assert.equal(r.excludedEstimates,1);
  assert.equal(r.outsidePeriod,1);
  assert.equal(r.usableOrderPhases,0);
  assert.equal(r.expectedOrderPhases,3);
  assert.equal(r.phases.road.ordersWithoutUsableEvidence,1);
  assert.equal(r.unclassifiedPeriodMs,t(100));
});

test('fully conflicting jobs have no usable evidence, not zero-duration work', () => {
  const r=report([order('a',['road']),order('b',['road'])],[
    obs('a','road',0,10),obs('b','road',0,10),
  ]);
  assert.equal(r.conflictMs,t(10));
  assert.equal(r.phases.road.ordersWithoutUsableEvidence,2);
  assert.equal(r.phases.road.expectedOrders,2);
  assert.equal(r.totalMs,0);
});

test('rejects unauthorized scope, inapplicable phases and malformed periods', () => {
  assert.throws(()=>report([order('a',['road'])],[obs('b','road',0,10)]));
  assert.throws(()=>report([order('a',['road'])],[obs('a','repair',0,10)]));
  assert.throws(()=>report([order('a',[]),order('a',[])],[]));
  assert.throws(()=>summarizeMasterWorkTime({fromMs:10,toMs:10,orders:[],observations:[]}));
  assert.throws(()=>summarizeMasterWorkTime({fromMs:0,toMs:367*86_400_000,orders:[],observations:[]}));
});
