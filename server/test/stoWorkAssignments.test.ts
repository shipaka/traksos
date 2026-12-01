import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseWorkPlan,parseWorkCancel,coversWorkPlan,sameWorkPlan,type WorkerAuthority} from '../src/domain/stoWorkAssignments.ts';
import {StoWorkAssignmentStore} from '../src/services/stoWorkAssignmentStore.ts';
import type {Db} from '../src/db/index.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),centerId:id(2),periodId:id(3)};
const raw={...scope,requestId:id(4),bookingId:id(5),workerId:id(6),kind:'engine',
  from:'2026-12-01T10:00:00.000Z',until:'2026-12-01T11:00:00.000Z'};
const p=parseWorkPlan(raw);
const g:WorkerAuthority={...scope,workerId:p.workerId,membershipId:id(7),from:new Date('2026-12-01T00:00:00Z'),
  until:new Date(p.until),kinds:['engine']};
test('validated canonical UTC intervals and exact input fields',()=>{
  assert.equal(p.kind,'engine');
  for(const x of [{...raw,until:raw.from},{...raw,until:'2026-12-03T10:00:00.000Z'},
    {...raw,from:'2026-12-01 10:00'},{...raw,kind:'not_real'},{...raw,actorId:id(8)}])assert.throws(()=>parseWorkPlan(x));
});
test('grant must cover exact worker, branch, legal period, skill and entire interval',()=>{
  assert.equal(coversWorkPlan(p,g),true);
  for(const x of [{...g,centerId:id(9)},{...g,periodId:id(9)},{...g,organizationId:id(9)},
    {...g,workerId:id(9)},{...g,kinds:[]},{...g,until:new Date(Date.parse(p.until)-1)},
    {...g,from:new Date(Date.parse(p.from)+1)}])assert.equal(coversWorkPlan(p,x),false);
});
test('exact replay distinguishes every plan field',()=>{
  assert.equal(sameWorkPlan(p,parseWorkPlan(raw)),true);
  assert.equal(sameWorkPlan(p,parseWorkPlan({...raw,workerId:id(9)})),false);
  assert.equal(sameWorkPlan(p,parseWorkPlan({...raw,until:'2026-12-01T11:01:00.000Z'})),false);
});
test('cancellation is scope-bound and requires a reason',()=>{
  const x={...scope,assignmentId:id(10),reason:'  Перенос  '};
  assert.equal(parseWorkCancel(x).reason,'Перенос');
  assert.throws(()=>parseWorkCancel({...x,reason:' '}));
  assert.throws(()=>parseWorkCancel({...x,workerId:id(6)}));
});
test('non-PG refuses write and missing manager grant denies before data access',async()=>{
  const authority={lockManager:async()=>null,lockWorker:async()=>{throw new Error('must not read worker');}};
  const mini=new StoWorkAssignmentStore({driver:'mini'} as Db,authority);
  await assert.rejects(mini.plan(id(8),raw),{status:503});
  const db={driver:'pg',tx:async(fn:(q:unknown)=>Promise<unknown>)=>fn({})} as Db;
  const store=new StoWorkAssignmentStore(db,authority);
  await assert.rejects(store.plan(id(8),raw),{status:403});
  await assert.rejects(store.cancel(id(8),{...scope,assignmentId:id(10),reason:'Перенос'}),{status:403});
});
