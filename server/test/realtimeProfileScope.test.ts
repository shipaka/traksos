import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realtimeProfileScope } from '../../web/src/realtimeProfileScope.ts';

const profile = { id:'synthetic-user', owner_id:'fleet-a', roles:['client','driver'] };

test('only confirmed profiles can enable realtime',()=>{
  assert.equal(realtimeProfileScope(profile,false),null);
  assert.equal(realtimeProfileScope(null,true),null);
  assert.ok(realtimeProfileScope(profile,true));
});

test('same account with changed employer or roles changes scope',()=>{
  const base=realtimeProfileScope(profile,true);
  assert.notEqual(realtimeProfileScope({...profile,owner_id:'fleet-b'},true),base);
  assert.notEqual(realtimeProfileScope({...profile,roles:['client']},true),base);
  assert.notEqual(realtimeProfileScope({...profile,id:'other-user'},true),base);
});

test('role ordering and duplication are not authority changes',()=>{
  const base=realtimeProfileScope(profile,true);
  assert.equal(realtimeProfileScope({...profile,roles:['driver','client','driver']},true),base);
  assert.deepEqual(profile.roles,['client','driver']);
});

test('invalid and empty profile scope cannot open managed realtime',()=>{
  assert.equal(realtimeProfileScope({...profile,id:''},true),null);
  assert.equal(realtimeProfileScope({...profile,roles:[]},true),null);
  assert.equal(realtimeProfileScope({...profile,roles:['']},true),null);
  assert.equal(realtimeProfileScope({...profile,owner_id:1} as unknown as typeof profile,true),null);
});
