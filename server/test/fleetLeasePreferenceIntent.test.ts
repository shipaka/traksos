import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeasePreferenceIntent} from '../src/services/fleetLeasePreferenceIntent.ts';
import type {LeasePreferenceAuthority} from '../src/services/fleetLeaseReminderPreferences.ts';

const actorId='10000000-0000-4000-8000-000000000001';
const caller={actorId,sessionHash:'a'.repeat(64)};
const scope={organizationId:'org-a',authorityEpoch:'epoch-a',recipientId:actorId};
const revision='20000000-0000-4000-8000-000000000001';

function fixture(){
  let current={...scope},rev:string|null=null,clock=1_000_000,allowed=true,authorized=true;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn({
    query:async(sql:string)=>sql.startsWith('set local')?[]:rev?[{
      organization_id:current.organizationId,recipient_id:current.recipientId,
      authority_epoch:current.authorityEpoch,revision:rev,enabled:true,lead_days:[7]
    }]:[]
  } as unknown as Queryable)} as unknown as Db;
  const authority:LeasePreferenceAuthority={
    lock:async(_q,c)=>authorized&&c.actorId===current.recipientId?{...current}:null,
    stillCurrent:async()=>authorized,
  };
  const options={key:Buffer.alloc(32,7),deploymentId:'test',ttlMs:3000,now:()=>clock,allow:()=>allowed};
  const api=createFleetLeasePreferenceIntent(db,authority,options);
  return {api,db,authority,options,setScope:(s:typeof scope)=>{current={...s};},
    setRevision:(r:string|null)=>{rev=r;},advance:(n:number)=>{clock+=n;},
    deny:()=>{authorized=false;},disable:()=>{allowed=false;}};
}
test('opaque intent is random and resolves only against exact live scope',async()=>{
  const f=fixture(),a=await f.api.issue(caller,scope,null),b=await f.api.issue(caller,scope,null);
  assert.ok(a&&b);assert.match(a,/^[A-Za-z0-9_-]{76}$/);assert.notEqual(a,b);
  assert.deepEqual(await f.api.resolve(caller,a,null),scope);
  assert.equal(await f.api.issue(caller,{...scope,organizationId:'other'},null),null);
  const bytes=Buffer.from(a,'base64url');
  assert.equal(bytes.length,57);assert.equal(bytes.includes(Buffer.from('org-a')),false);
});
test('tampering, noncanonical encoding and another session fail closed',async()=>{
  const f=fixture(),a=await f.api.issue(caller,scope,null);assert.ok(a);
  const bytes=Buffer.from(a,'base64url');bytes[40]=bytes[40]!^1;
  assert.equal(await f.api.resolve(caller,bytes.toString('base64url'),null),null);
  assert.equal(await f.api.resolve(caller,a+'=',null),null);
  assert.equal(await f.api.resolve({...caller,sessionHash:'b'.repeat(64)},a,null),null);
  assert.equal(await f.api.resolve({...caller,actorId:'10000000-0000-4000-8000-000000000002'},a,null),null);
});
test('expiry and backwards clock reject previously issued intent',async()=>{
  const f=fixture(),a=await f.api.issue(caller,scope,null);assert.ok(a);
  f.advance(-1);assert.equal(await f.api.resolve(caller,a,null),null);
  f.advance(3000);assert.deepEqual(await f.api.resolve(caller,a,null),scope);
  f.advance(1);assert.equal(await f.api.resolve(caller,a,null),null);
});
test('changed organization or authority epoch invalidates even a null revision',async()=>{
  const f=fixture(),a=await f.api.issue(caller,scope,null);assert.ok(a);
  f.setScope({...scope,authorityEpoch:'epoch-b'});
  assert.equal(await f.api.resolve(caller,a,null),null);
  f.setScope({...scope,organizationId:'org-b'});
  assert.equal(await f.api.resolve(caller,a,null),null);
});
test('changed revision requires a fresh read and a new intent',async()=>{
  const f=fixture(),a=await f.api.issue(caller,scope,null);assert.ok(a);
  f.setRevision(revision);
  assert.equal(await f.api.resolve(caller,a,null),null);
  assert.equal(await f.api.resolve(caller,a,revision),null);
  assert.equal(await f.api.issue(caller,scope,null),null);
  const b=await f.api.issue(caller,scope,revision);assert.ok(b);
  assert.deepEqual(await f.api.resolve(caller,b,revision),scope);
});
test('different deployment, key or live authority denies resolution',async()=>{
  const f=fixture(),a=await f.api.issue(caller,scope,null);assert.ok(a);
  for(const options of [{...f.options,deploymentId:'other'},{...f.options,key:Buffer.alloc(32,8)}]){
    const other=createFleetLeasePreferenceIntent(f.db,f.authority,options);
    assert.equal(await other.resolve(caller,a,null),null);
  }
  f.deny();assert.equal(await f.api.resolve(caller,a,null),null);
  assert.equal(await f.api.issue(caller,scope,null),null);
});
test('disabled gate and malformed configuration fail closed',async()=>{
  const f=fixture(),a=await f.api.issue(caller,scope,null);assert.ok(a);
  f.disable();assert.equal(await f.api.resolve(caller,a,null),null);
  assert.equal(await f.api.issue(caller,scope,null),null);
  assert.throws(()=>createFleetLeasePreferenceIntent(f.db,f.authority,{...f.options,key:Buffer.alloc(16)}),/configuration/);
  assert.throws(()=>createFleetLeasePreferenceIntent(f.db,f.authority,{...f.options,ttlMs:300001}),/configuration/);
});
