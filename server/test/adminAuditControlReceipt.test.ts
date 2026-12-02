import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditControlReceipt as create} from '../src/services/adminAuditControlReceipt.ts';
import type {AuditControlRevocation,AuditControlRevocationOptions} from '../src/services/adminAuditControlRevocation.ts';
const ownerId='00000000-0000-4000-8000-000000000001',operationId='00000000-0000-4000-8000-000000000002';
const opts:AuditControlRevocationOptions={enabled:true,sandbox:false,deployment:'synthetic-prod',ownerId,controlRole:'audit_control_test'};
const command:AuditControlRevocation={operationId,expectedGeneration:'1',action:'disable_audit'};
const receipt={operation_id:operationId,owner_id:ownerId,previous_generation:'1',new_generation:'2',action:'disable_audit',control_role:opts.controlRole,current_generation:'3'};
function fixture(row:typeof receipt|null=receipt){
  const calls:Array<{sql:string;params?:unknown[]}>=[];let login=opts.controlRole,effective=opts.controlRole,fail=false,transactions=0;
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{calls.push({sql});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});if(fail)throw Error('private database details');
      if(sql.includes('session_user::text as login'))return {login,effective} as T;
      if(sql.includes('from admin_audit_control_receipt'))return row as T|null;
      throw Error('unexpected SQL');
    }
  };
  const db:Db={...q,driver:'pg',exec:async()=>{},close:async()=>{},tx:async fn=>{transactions++;return fn(q);}};
  return {db,calls,run:create(db,opts),role:(l:string,e:string)=>{login=l;effective=e;},fail:()=>{fail=true;},count:()=>transactions};
}
test('exact receipt confirms a historical generation even after subsequent control changes',async()=>{
  const f=fixture();assert.deepEqual(await f.run(command),{status:'confirmed',generation:'2'});
  assert.equal(f.calls[0]?.sql,'set transaction read only');
  assert.deepEqual(f.calls.at(-1)?.params,[opts.deployment,ownerId,operationId]);
  assert.ok(f.calls.every(c=>!/^\s*(insert|update|delete|truncate)\b/i.test(c.sql)));
});
test('missing receipt remains unresolved; never a negative acknowledgement',async()=>{
  assert.deepEqual(await fixture(null).run(command),{status:'unresolved'});
});
test('a mismatching command, generation, owner, operation or writer cannot be confirmed',async()=>{
  for(const row of [{...receipt,action:'invalidate_grants'},{...receipt,previous_generation:'2'},
    {...receipt,new_generation:'3'},{...receipt,owner_id:operationId},{...receipt,operation_id:ownerId},
    {...receipt,control_role:'another_writer'}]){
    assert.deepEqual(await fixture(row).run(command),{status:'conflict'});
  }
});
test('malformed or regressed current generation fails closed',async()=>{
  for(const current_generation of ['1','01','9223372036854775808','oops'])
    assert.deepEqual(await fixture({...receipt,current_generation}).run(command),{status:'unavailable'});
});
test('maximum bigint resulting generation remains reconcilable',async()=>{
  const f=fixture({...receipt,previous_generation:'9223372036854775806',new_generation:'9223372036854775807',current_generation:'9223372036854775807'});
  assert.deepEqual(await f.run({...command,expectedGeneration:'9223372036854775806'}),{status:'confirmed',generation:'9223372036854775807'});
});
test('incorrect login, effective role and database errors do not disclose details',async()=>{
  const f=fixture();f.role('runtime',opts.controlRole);
  assert.deepEqual(await f.run(command),{status:'unavailable'});
  f.role(opts.controlRole,'runtime');assert.deepEqual(await f.run(command),{status:'unavailable'});
  assert.ok(!f.calls.some(c=>c.sql.includes('from admin_audit_control_receipt')));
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
