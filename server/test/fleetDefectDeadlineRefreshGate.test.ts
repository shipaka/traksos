import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeadlineRefreshGate} from '../../web/src/screens/fleetDefectDeadlineRefreshGate.ts';
import {createDeadlineCabinetMemory} from '../../web/src/screens/fleetDefectDeadlineCabinetMemory.ts';
test('normal cadence, active requests defer but never past 35 seconds',()=>{
  let t=0;const g=createDeadlineRefreshGate(()=>t);
  t=19999;assert.equal(g.shouldRefresh(),false);
  t=20000;assert.equal(g.shouldRefresh(),true);
  const done=g.begin();assert.equal(g.shouldRefresh(),false);
  t=34999;assert.equal(g.shouldRefresh(),false);
  t=35000;assert.equal(g.shouldRefresh(),true);done();
});
test('all concurrent requests must finish; finish is idempotent',()=>{
  let t=0;const g=createDeadlineRefreshGate(()=>t);
  const a=g.begin(),b=g.begin();t=20000;a();a();assert.equal(g.shouldRefresh(),false);
  b();assert.equal(g.shouldRefresh(),true);
});
test('hard reset clears all old leases; late finish cannot release new read',()=>{
  let t=0;const g=createDeadlineRefreshGate(()=>t);
  const a=g.begin();t=20000;g.reset();const b=g.begin();a();
  t=40000;assert.equal(g.shouldRefresh(),false);b();assert.equal(g.shouldRefresh(),true);
});
test('a clock anomaly does not indefinitely postpone refresh',()=>{
  let t=1;const g=createDeadlineRefreshGate(()=>t);g.begin();t=0;
  assert.equal(g.shouldRefresh(),true);t=NaN;assert.equal(g.shouldRefresh(),true);
});
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),membershipId:id(2),audience:'owner' as const};
test('draft remains separate from applied period and is never a report',()=>{
  const m=createDeadlineCabinetMemory();m.open(0,s);
  const applied={from:'2026-12-03',to:'2026-12-10'};m.apply(0,s,applied);
  assert.equal(m.saveDraft(0,s,{from:'2026-12-05',to:''}),true);
  assert.equal(m.saveDraft(0,s,{from:'bad',to:''}),false);
  const n=m.advance(true);
  assert.deepEqual(m.read(n,s)?.period,applied);assert.deepEqual(m.readDraft(n,s),{from:'2026-12-05',to:''});
  assert.equal(m.saveDraft(0,s,applied),false);
  m.forget(n,s);assert.equal(m.readDraft(n,s),null);
});
test('draft cleared on missing membership or security reset',()=>{
  const m=createDeadlineCabinetMemory();m.open(0,s);m.saveDraft(0,s,{from:'',to:'2026-12-10'});
  m.retain(0,[]);assert.equal(m.readDraft(0,s),null);
  m.open(0,s);m.saveDraft(0,s,{from:'',to:''});
  const n=m.advance(false);assert.equal(m.readDraft(n,s),null);
});
