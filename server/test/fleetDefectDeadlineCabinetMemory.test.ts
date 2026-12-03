import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeadlineCabinetMemory} from '../../web/src/screens/fleetDefectDeadlineCabinetMemory.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),membershipId:id(2),audience:'mechanic' as const};
const period={from:'2026-12-03',to:'2026-12-16'};
test('routine refresh retains only explicit opened intent and validated dates',()=>{
  const m=createDeadlineCabinetMemory();assert.equal(m.read(0,scope),null);
  assert.equal(m.apply(0,scope,period),false);assert.equal(m.open(0,scope),true);
  assert.equal(m.apply(0,scope,period),true);
  const next=m.advance(true);
  assert.equal(m.read(0,scope),null);assert.deepEqual(m.read(next,scope),{opened:true,period});
});
test('stale generation cannot save, open, forget or prune current selection',()=>{
  const m=createDeadlineCabinetMemory();m.open(0,scope);m.apply(0,scope,period);
  const next=m.advance(true);
  assert.equal(m.open(0,scope),false);assert.equal(m.apply(0,scope,{from:'2026-12-01',to:'2026-12-02'}),false);
  m.forget(0,scope);m.retain(0,[]);assert.deepEqual(m.read(next,scope)?.period,period);
});
test('security reset removes all choices; scope cannot survive ABA reassignment',()=>{
  const m=createDeadlineCabinetMemory();m.open(0,scope);m.apply(0,scope,period);
  const next=m.advance(false);
  assert.equal(m.read(next,scope),null);
  assert.equal(m.read(next,{...scope,membershipId:id(3)}),null);
  assert.equal(m.apply(next,scope,period),false);
});
test('fresh membership pruning and independent failed capability clear exact contexts',()=>{
  const m=createDeadlineCabinetMemory(),other={...scope,organizationId:id(4),membershipId:id(5)};
  m.open(0,scope);m.open(0,other);m.apply(0,scope,period);
  const next=m.advance(true);m.retain(next,[other]);
  assert.equal(m.read(next,scope),null);assert.ok(m.read(next,other));
  m.forget(next,other);assert.equal(m.read(next,other),null);
});
test('invalid ranges and foreign roles cannot be restored; copies contain dates only',()=>{
  const m=createDeadlineCabinetMemory();m.open(0,scope);
  assert.equal(m.apply(0,scope,{from:'2026-02-29',to:'2026-03-01'}),false);
  assert.equal(m.apply(0,scope,{from:'2026-01-01',to:'2026-04-01'}),false);
  assert.equal(m.apply(0,{...scope,audience:'owner'},period),false);
  m.apply(0,scope,{...period,report:'private'} as typeof period);
  const c=m.read(0,scope)!;assert.deepEqual(c,{opened:true,period});
  c.period!.from='2025-01-01';assert.equal(m.read(0,scope)?.period?.from,period.from);
});
test('session instances isolated and no unbounded context accumulation',()=>{
  const m=createDeadlineCabinetMemory();m.open(0,scope);m.open(0,{...scope,membershipId:id(4)});
  assert.equal(m.open(0,{...scope,membershipId:id(5)}),false);
  assert.equal(createDeadlineCabinetMemory().read(0,scope),null);
});
