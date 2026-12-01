import {test} from 'node:test';
import assert from 'node:assert/strict';
import {odometerKm,projectOdometerWindow,type OdometerPoint} from '../src/domain/fleetOdometerWindow.ts';
const from='2026-12-01T10:00:00.000Z',middle='2026-12-02T10:00:00.000Z',
  to='2026-12-03T10:00:00.000Z',asOf='2026-12-04T10:00:00.000Z';
const w={from,to,asOf};
const p=(id:string,at:string,km:number,previousId:string|null,segmentId='a'):OdometerPoint=>
  ({id,observedAt:at,status:'confirmed',reviewedAt:asOf,km,continuity:previousId?'continuous':'baseline',previousId,segmentId});
const points=()=>[p('a',from,1000,null),p('b',middle,1100,'a'),p('c',to,1500,'b')];
test('exact boundaries and human-confirmed linked readings yield one segment',()=>{
  const r=projectOdometerWindow(w,points());assert.equal(r.coverage,'complete');
  assert.equal(r.end!.km-r.start!.km,500);
});
test('missing boundary and gap cannot be interpolated',()=>{
  assert.equal(projectOdometerWindow(w,points().slice(1)).coverage,'partial');
  assert.equal(projectOdometerWindow(w,[points()[0],points()[2]]).coverage,'partial');
});
test('replacement and roll-back prevent complete coverage',()=>{
  const reset=points();reset[1].continuity='reset';reset[1].segmentId='b';
  assert.equal(projectOdometerWindow(w,reset).coverage,'partial');
  const roll=points();roll[1].km=900;
  assert.equal(projectOdometerWindow(w,roll).coverage,'partial');
});
test('unresolved photo blocks period; rejection alone never creates mileage',()=>{
  const pending:OdometerPoint={id:'d',observedAt:middle,status:'pending',reviewedAt:null,km:null,continuity:null,previousId:null,segmentId:null};
  assert.equal(projectOdometerWindow(w,[...points(),pending]).coverage,'partial');
  assert.equal(projectOdometerWindow(w,[{...pending,status:'rejected',reviewedAt:asOf}]).coverage,'unavailable');
});
test('future review and duplicate evidence rejected',()=>{
  const future=points();future[1].reviewedAt='2026-12-05T00:00:00.000Z';
  assert.throws(()=>projectOdometerWindow(w,future));
  assert.throws(()=>projectOdometerWindow(w,[...points(),points()[0]]));
});
test('miles convert once; no fractional, negative or oversized reading',()=>{
  assert.equal(odometerKm(100,'mi'),161);assert.equal(odometerKm(100,'km'),100);
  assert.throws(()=>odometerKm(1.5,'mi'));assert.throws(()=>odometerKm(-1,'km'));
});
test('empty scope is unavailable; zero change is valid evidence not a usable rate',()=>{
  assert.equal(projectOdometerWindow(w,[]).coverage,'unavailable');
  const zero=[p('a',from,1000,null),p('c',to,1000,'a')];
  const r=projectOdometerWindow(w,zero);assert.equal(r.coverage,'complete');
  assert.equal(r.end!.km-r.start!.km,0);
});
