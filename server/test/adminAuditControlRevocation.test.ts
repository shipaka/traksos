import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditControlRevocation as create,type AuditControlRevocationOptions,type AuditControlRevocation} from '../src/services/adminAuditControlRevocation.ts';
const ownerId='00000000-0000-4000-8000-000000000001';
const operationId='00000000-0000-4000-8000-000000000002';
const opts:AuditControlRevocationOptions={enabled:true,sandbox:false,deployment:'synthetic-prod',ownerId,controlRole:'audit_control_test'};
const command:AuditControlRevocation={operationId,expectedGeneration:'1',action:'disable_audit'};
function fixture(){
  let state={generation:'1',enabled:true},receipts:string[]=[],login=opts.controlRole,effective=opts.controlRole,failReceipt=false,transactions=0;
  const calls:Array<{sql:string;params?:unknown[]}>=[];
  const base:Queryable={async query<T>():Promise<T[]>{throw Error('outside tx');},async one<T>():Promise<T|null>{throw Error('outside tx');}};
  const db:Db={...base,driver:'pg',exec:async()=>{},close:async()=>{},tx:async fn=>{
    transactions++;let staged={...state};const journal=[...receipts];
    const q:Queryable={async query<T>(sql:string):Promise<T[]>{calls.push({sql});return [];},
      async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
        calls.push({sql,params});
        if(sql.includes('session_user::text as login'))return {login,effective} as T;
        if(sql.includes('for update'))return {...staged} as T;
        if(sql.includes('update admin_audit_control')){
          if(params?.[2]!==staged.generation)return null;
          staged={generation:(BigInt(staged.generation)+1n).toString(),enabled:params[3]===true};
          return {...staged} as T;
        }
        if(sql.includes('insert into admin_audit_control_receipt')){
          if(failReceipt||journal.includes(String(params?.[1])))throw Error('private receipt error');
          journal.push(String(params?.[1]));return {operation_id:params?.[1]} as T;
        }
        throw Error('unexpected SQL');
      }};
    const result=await fn(q);state=staged;receipts=journal;return result;
  }};
  return {db,calls,run:create(db,opts),state:()=>({...state}),receipts:()=>[...receipts],count:()=>transactions,
    role:(l:string,e:string)=>{login=l;effective=e;},fail:()=>{failReceipt=true;}};
}
test('disable audit and increment generation with receipt in same transaction',async()=>{
  const f=fixture();assert.deepEqual(await f.run(command),{status:'applied',generation:'2'});
  assert.deepEqual(f.state(),{generation:'2',enabled:false});assert.deepEqual(f.receipts(),[operationId]);
  assert.ok(f.calls.some(c=>c.sql.includes('for update')&&c.params?.[1]===ownerId));
});
test('invalidate grants preserves current enabled state and never restores',async()=>{
  const f=fixture();assert.equal((await f.run({...command,action:'invalidate_grants'})).status,'applied');
  assert.equal(f.state().enabled,true);
  await f.run({...command,operationId:'00000000-0000-4000-8000-000000000003',expectedGeneration:'2'});
  await f.run({...command,operationId:'00000000-0000-4000-8000-000000000004',expectedGeneration:'3',action:'invalidate_grants'});
  assert.deepEqual(f.state(),{generation:'4',enabled:false});
});
test('stale generation and duplicate operation do not commit another update',async()=>{
  const f=fixture();await f.run(command);
  assert.deepEqual(await f.run(command),{status:'conflict'});
  assert.deepEqual(await f.run({...command,expectedGeneration:'2'}),{status:'unavailable'});
  assert.equal(f.state().generation,'2');assert.equal(f.receipts().length,1);
});
test('receipt failure rolls back generation and disabled state',async()=>{
  const f=fixture();f.fail();assert.deepEqual(await f.run(command),{status:'unavailable'});
  assert.deepEqual(f.state(),{generation:'1',enabled:true});assert.deepEqual(f.receipts(),[]);
});
test('runtime or set-role impersonation is denied before control query',async()=>{
  const f=fixture();
  for(const [login,effective] of [['runtime',opts.controlRole],[opts.controlRole,'runtime']]){
    f.role(login,effective);assert.deepEqual(await f.run(command),{status:'unavailable'});
  }
  assert.ok(!f.calls.some(c=>c.sql.includes('for update')));
});
test('invalid input, disabled config, sandbox, unsupported driver do not begin transaction',async()=>{
  const f=fixture();
  for(const expectedGeneration of ['0','01','-1','9223372036854775807'])
    assert.equal((await f.run({...command,expectedGeneration})).status,'unavailable');
  for(const o of [null,{...opts,enabled:false},{...opts,sandbox:true},{...opts,controlRole:'bad role'}])
    assert.equal((await create(f.db,o)(command)).status,'unavailable');
  assert.equal((await create({...f.db,driver:'mini'},opts)(command)).status,'unavailable');assert.equal(f.count(),0);
});
