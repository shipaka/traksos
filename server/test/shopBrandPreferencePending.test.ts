import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PersonalPreferencePending,canRetryPersonalPreference} from '../../web/src/screens/shopBrandPreferencePending.ts';
const id='10000000-0000-4000-8000-000000000091';
const cmd=()=>({category:'brakes',expectedVersion:1,requestId:id,brands:['A','B']});
const pref=(version=1,category='brakes')=>({category,version,brands:['A']});

test('one mounted session retains exact pending command and restores a detached copy after fresh read',()=>{
  const store=new PersonalPreferencePending('brakes'),input=cmd();
  assert.equal(store.hasPending(),false);
  assert.equal(store.recover(pref()),null);
  assert.equal(store.remember(input),true);
  input.brands.reverse();
  const recovered=store.recover(pref())!;
  assert.deepEqual(recovered,cmd());
  recovered.brands.push('C');
  assert.deepEqual(store.recover(pref()),cmd());
  assert.equal(store.remember(cmd()),true);
});

test('pending command cannot be silently replaced or recovered in another category',()=>{
  const store=new PersonalPreferencePending('brakes');
  assert.equal(store.remember({...cmd(),category:'engine'}),false);
  assert.equal(store.remember(cmd()),true);
  for(const changed of [{...cmd(),expectedVersion:2},{...cmd(),requestId:id.replace('091','092')},{...cmd(),brands:['B','A']}])
    assert.equal(store.remember(changed),false);
  assert.equal(store.recover(pref(1,'engine')),null);
  assert.deepEqual(store.recover(pref()),cmd());
});

test('moved revision preserves historical receipt context but prevents manual repeat',()=>{
  const store=new PersonalPreferencePending('brakes');
  store.remember(cmd());
  assert.deepEqual(store.recover(pref(2)),cmd());
  assert.equal(canRetryPersonalPreference(pref(2),cmd()),false);
  assert.equal(canRetryPersonalPreference(pref(0),cmd()),false);
  assert.equal(canRetryPersonalPreference(pref(1,'engine'),cmd()),false);
  assert.equal(canRetryPersonalPreference(pref(),cmd()),true);
});

test('explicit clear or new mounted instance cannot recover previous command',()=>{
  const store=new PersonalPreferencePending('brakes');
  store.remember(cmd());
  assert.equal(new PersonalPreferencePending('brakes').recover(pref()),null);
  store.clear();
  assert.equal(store.hasPending(),false);
  assert.equal(store.recover(pref()),null);
  assert.equal(store.remember({...cmd(),expectedVersion:2}),true);
});
