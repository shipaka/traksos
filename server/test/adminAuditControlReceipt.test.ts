import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditControlReceipt as create} from '../src/services/adminAuditControlReceipt.ts';
import type {AuditControlRevocation,AuditControlRevocationOptions} from '../src/services/adminAuditControlRevocation.ts';
const ownerId='00000000-0000-4000-8000-000000000001',operationId='00000000-0000-4000-8000-000000000002';
const opts:AuditControlRevocationOptions={enabled:true,sandbox:false,deployment:'synthetic-prod',ownerId,controlRole:'audit_control_test'};
const command:AuditControlRevocation={operationId,expectedGeneration:'1',action:'disable_audit'};
const receipt:{status:string;generation:string|null}={status:'confirmed',generation:'2'};
function fixture(row:typeof receipt|null=receipt){
  const calls:Array<{sql:string;params?:unknown[]}>=[];let login=opts.controlRole,effective=opts.controlRole,fail=false,transactions=0;
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{calls.push({sql});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});if(fail)throw Error('private database details');
      if(sql.includes('session_user::text as login'))return {login,effective} as T;
      if(sql.includes('public.admin_audit_reconcile')){
        if(params?.[0]!==opts.deployment||params?.[1]!==ownerId)throw Error('scope denied');
        return row as T|null;
      }
      throw Error('unexpected SQL');
    }
  };
  const db:Db={...q,driver:'pg',exec:async()=>{},close:async()=>{},tx:async fn=>{transactions++;return fn(q);}};
  return {db,calls,run:create(db,opts),role:(l:string,e:string)=>{login=l;effective=e;},fail:()=>{fail=true;},count:()=>transactions};
}
test('exact receipt confirms a historical generation even after subsequent control changes',async()=>{
  const f=fixture();assert.deepEqual(await f.run(command),{status:'confirmed',generation:'2'});
  assert.equal(f.calls[0]?.sql,'set transaction read only');
  assert.deepEqual(f.calls.at(-1)?.params,[opts.deployment,ownerId,operationId,'1','disable_audit']);
  assert.ok(f.calls.every(c=>!/^\s*(insert|update|delete|truncate)\b/i.test(c.sql)));
});
test('missing receipt remains unresolved; absent function result fails closed',async()=>{
  assert.deepEqual(await fixture({status:'unresolved',generation:null}).run(command),{status:'unresolved'});
  assert.deepEqual(await fixture(null).run(command),{status:'unavailable'});
});
test('conflicting or unavailable command result is never confirmed',async()=>{
  for(const status of ['conflict','unavailable'] as const)
    assert.deepEqual(await fixture({status,generation:null}).run(command),{status});
});
test('unknown status, unexpected generation or metadata on failure fails closed',async()=>{
  for(const row of [{status:'confirmed',generation:'1'},{status:'confirmed',generation:'02'},
    {status:'confirmed',generation:null},{status:'unresolved',generation:'2'},
    {status:'conflict',generation:'2'},{status:'other',generation:null}]){
    assert.deepEqual(await fixture(row).run(command),{status:'unavailable'});
  }
});
test('maximum bigint resulting generation remains reconcilable',async()=>{
  const f=fixture({status:'confirmed',generation:'9223372036854775807'});
  assert.deepEqual(await f.run({...command,expectedGeneration:'9223372036854775806'}),{status:'confirmed',generation:'9223372036854775807'});
});
test('incorrect login, effective role and database errors do not disclose details',async()=>{
  const f=fixture();f.role('runtime',opts.controlRole);
  assert.deepEqual(await f.run(command),{status:'unavailable'});
  f.role(opts.controlRole,'runtime');assert.deepEqual(await f.run(command),{status:'unavailable'});
  assert.ok(!f.calls.some(c=>c.sql.includes('public.admin_audit_reconcile')));
  f.fail();assert.deepEqual(await f.run(command),{status:'unavailable'});
});
test('unsupported driver, disabled configuration, sandbox and malformed input never query',async()=>{
  const f=fixture();
  for(const o of [null,{...opts,enabled:false},{...opts,sandbox:true}])
    assert.deepEqual(await create(f.db,o)(command),{status:'unavailable'});
  assert.deepEqual(await create({...f.db,driver:'mini'},opts)(command),{status:'unavailable'});
  for(const expectedGeneration of ['0','01','9223372036854775807'])
    assert.deepEqual(await f.run({...command,expectedGeneration}),{status:'unavailable'});
  assert.equal(f.count(),0);
});
test('protected function receives exact scope and denies mismatched binding',async()=>{
  const f=fixture();
  assert.deepEqual(await create(f.db,{...opts,deployment:'other-deployment'})(command),{status:'unavailable'});
  assert.deepEqual(await create(f.db,{...opts,ownerId:operationId})(command),{status:'unavailable'});
  assert.ok(f.calls.every(c=>!c.sql.includes('from admin_audit_control_receipt')&&!c.sql.includes('join admin_audit_control')));
});
