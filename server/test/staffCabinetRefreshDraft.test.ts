import test from 'node:test';
import assert from 'node:assert/strict';
import {StaffCabinetRefreshDrafts} from '../../web/src/screens/staffCabinetRefreshDraft.ts';

test('staff drafts survive a view remount but not a fresh session',()=>{
  const session=new StaffCabinetRefreshDrafts();
  session.write('owner:membership-1',{phone:'synthetic draft',role:'mechanic'});
  session.write('accountant:membership-2','page-2');
  assert.deepEqual(session.read('owner:membership-1',null),{phone:'synthetic draft',role:'mechanic'});
  assert.equal(session.read('accountant:membership-2',null),'page-2');
  assert.equal(new StaffCabinetRefreshDrafts().read('accountant:membership-2',null),null);
});
test('revoked or changed role scopes and failed reads discard drafts',()=>{
  const session=new StaffCabinetRefreshDrafts();
  session.write('owner:a','draft');session.write('accountant:b','cursor');
  session.retain(['mechanic:b']);
  assert.equal(session.read('owner:a',null),null);
  assert.equal(session.read('accountant:b',null),null);
  session.write('mechanic:b','cursor');session.forget('mechanic:b');
  assert.equal(session.read('mechanic:b',null),null);
  session.write('manage','draft');session.clear();
  assert.equal(session.read('manage',null),null);
});
test('command gate survives clear and rejects duplicate release',()=>{
  const session=new StaffCabinetRefreshDrafts();
  const first=session.begin();assert.ok(first);assert.equal(session.begin(),null);
  session.clear();assert.equal(session.busy,true);assert.equal(session.begin(),null);
  first();const second=session.begin();assert.ok(second);first();
  assert.equal(session.busy,true);second();assert.equal(session.busy,false);
});

test('hard invalidation advances generation; command subscribers see the shared gate',()=>{
  const session=new StaffCabinetRefreshDrafts();
  const before=session.generation, states:boolean[]=[];
  const off=session.subscribe(()=>states.push(session.getBusy()));
  const release=session.begin();assert.ok(release);
  session.clear();assert.equal(session.generation,before+1);
  assert.equal(session.getBusy(),true);release();off();
  const again=session.begin();assert.ok(again);again();
  assert.deepEqual(states,[true,false]);
});
