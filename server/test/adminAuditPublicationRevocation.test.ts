import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditPublicationRevocation as create} from '../src/ops/adminAuditPublicationRevocation.ts';
import {fixture,caller} from './adminAuditPublicationFixture.ts';
const approver={...caller,login:'audit_approver',effective:'audit_approver',now_ms:'999'};
function setup(o:{session?:unknown;result?:unknown;commitFails?:boolean}={}){
  const f=fixture(),opts={...f.opts,approverRole:approver.login};
  let tx=0;const calls:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{calls.push({sql,params});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});
      if(sql.includes('session_user::text'))return (o.session??approver) as T;
      if(sql.includes('admin_audit_revoke_publication'))return (o.result===undefined?{revoked_generation:'42'}:o.result) as T|null;
      throw Error('unexpected SQL');
    }
  };
  const db:Db={...f.db,tx:async fn=>{tx++;const result=await fn(q);if(o.commitFails)throw Error('unknown commit');return result;}};
  return {...f,opts,db,calls,count:()=>tx,run:create(db,opts)!};
}
test('deny-only revocation can operate after original approval expiry without new signature',async()=>{
  const f=setup();assert.deepEqual(await f.run('42'),{status:'revoked',generation:'42'});
  const c=f.calls.find(c=>c.sql.includes('admin_audit_revoke_publication'))!;
  assert.deepEqual(c.params,[f.opts.deployment,f.opts.ownerId,'42']);
  assert.ok(!f.calls.some(c=>c.sql.includes('from audit_log')||c.sql.includes('admin_audit_publish_disabled')||c.sql.includes('admin_audit_register_publication')));
});
test('publisher, replica, read-only connection and mismatched DB denied',async()=>{
  for(const session of [caller,{...approver,primary:false},{...approver,read_only:'on'},{...approver,db:'other'}]){
    const f=setup({session});assert.deepEqual(await f.run('42'),{status:'unavailable'});
    assert.ok(!f.calls.some(c=>c.sql.includes('admin_audit_revoke_publication')));
  }
});
test('invalid bigint inputs and disabled config fail closed without transaction',async()=>{
  const f=setup();
  for(const g of ['0','01','-1','1.0','9223372036854775807','9223372036854775808','x'])
    assert.deepEqual(await f.run(g),{status:'unavailable'});
  assert.equal(f.count(),0);
  assert.equal(create(f.db,{...f.opts,approverRole:f.opts.publisherRole}),null);
  assert.equal(create(f.db,{...f.opts,sandbox:true}),null);
});
test('missing or already revoked approval returns conflict, unknown result remains unavailable',async()=>{
  for(const [o,expected] of [[{result:null},{status:'conflict'}],[{result:{revoked_generation:'43'}},{status:'unavailable'}],
    [{commitFails:true},{status:'unavailable'}]] as const){
    const f=setup(o);assert.deepEqual(await f.run('42'),expected);assert.equal(f.count(),1);
  }
});
