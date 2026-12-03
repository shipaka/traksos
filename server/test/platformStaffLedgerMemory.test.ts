import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StaffLedgerMemory,type LedgerPreferences} from '../../web/src/screens/platformStaffLedgerMemory.ts';
import type {Discovery,StaffRole} from '../../web/src/screens/platformStaffView.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const snapshot=(id:string,role:StaffRole='accountant',state:'active'|'invited'='active'):Discovery=>({enabled:true,canManage:false,assignments:[{id,role,state,expiresAt:'2026-12-03T00:00:00.000Z'}]});
const selection:LedgerPreferences={open:true,account:'platform',window:'30d'};
const empty:LedgerPreferences={open:false,account:'all',window:null};
test('routine refresh remembers explicit choices only after fresh matching discovery',()=>{
  const m=new StaffLedgerMemory();
  assert.equal(m.write(0,id,selection),false);
  m.bind(0,snapshot(id));assert.equal(m.write(0,id,selection),true);
  const next=m.refresh(false);
  assert.deepEqual(m.read(next,id),empty);
  m.bind(next,snapshot(id));assert.deepEqual(m.read(next,id),selection);
});
test('retired reads and callbacks cannot affect the current assignment generation',()=>{
  const m=new StaffLedgerMemory();
  m.bind(0,snapshot(id));m.write(0,id,selection);
  const next=m.refresh(false);
  m.bind(next,snapshot(id));
  m.bind(0,snapshot(other));m.forget(0,id);
  assert.equal(m.write(0,id,empty),false);
  assert.deepEqual(m.read(next,id),selection);
});
test('hard refresh discards all report choices even for the same assignment',()=>{
  const m=new StaffLedgerMemory();
  m.bind(0,snapshot(id));m.write(0,id,selection);
  const next=m.refresh(true);m.bind(next,snapshot(id));
  assert.deepEqual(m.read(next,id),empty);
});
test('different assignment, role, invitation, owner or absent access clears preferences',()=>{
  for(const d of [snapshot(other),snapshot(id,'analyst'),snapshot(id,'accountant','invited'),null,
    {enabled:true,canManage:true,assignments:[]},{enabled:false,canManage:false,assignments:[]}] as (Discovery|null)[]){
    const m=new StaffLedgerMemory();m.bind(0,snapshot(id));m.write(0,id,selection);
    const next=m.refresh(false);m.bind(next,d);
    assert.deepEqual(m.read(next,id),empty);
    m.bind(next,snapshot(id));assert.deepEqual(m.read(next,id),empty);
  }
});
test('report errors discard remembered choice without preventing explicit retry or close',()=>{
  const m=new StaffLedgerMemory();m.bind(0,snapshot(id));m.write(0,id,selection);
  m.forget(0,other);assert.deepEqual(m.read(0,id),selection);
  m.forget(0,id);assert.deepEqual(m.read(0,id),empty);
  assert.equal(m.write(0,id,{...selection,open:false}),true);
  assert.deepEqual(m.read(0,id),{open:false,account:'all',window:'30d'});
});
test('memory projects only supported preferences and returns detached values',()=>{
  const m=new StaffLedgerMemory();m.bind(0,snapshot(id));
  assert.equal(m.write(0,id,{...selection,account:'private'} as unknown as LedgerPreferences),false);
  assert.equal(m.write(0,id,{...selection,window:'90d'} as unknown as LedgerPreferences),false);
  assert.equal(m.write(0,id,{...selection,private:'forbidden'} as LedgerPreferences),true);
  const copy=m.read(0,id);copy.window=null;
  assert.deepEqual(m.read(0,id),selection);
  assert.equal(Object.keys(m.read(0,id)).sort().join(','),'account,open,window');
});
