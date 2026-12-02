import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditPublicationRegistration as create} from '../src/ops/adminAuditPublicationRegistration.ts';
import {fixture,caller,raw} from './adminAuditPublicationFixture.ts';

const approver={...caller,login:'audit_approver',effective:'audit_approver'};
function setup(o:{first?:unknown;last?:unknown;raw?:unknown;result?:unknown;commitFails?:boolean}={}){
  const f=fixture(),opts={...f.opts,approverRole:approver.login};
  let reads=0,tx=0;const calls:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      calls.push({sql,params});return (sql.includes('from audit_log')?o.raw??[raw]:[]) as T[];
    },
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});
      if(sql.includes('session_user::text'))return (++reads===1?o.first??approver:o.last??approver) as T;
      if(sql.includes('admin_audit_register_publication'))return (o.result===undefined?{approved_generation:'42'}:o.result) as T|null;
      if(sql.includes('clock_timestamp()'))return {now_ms:'220'} as T;
      throw Error('unexpected SQL');
    }
  };
  const db:Db={...f.db,tx:async fn=>{tx++;const result=await fn(q);if(o.commitFails)throw Error('unknown commit');return result;}};
  return {...f,opts,db,calls,count:()=>tx,run:create(db,opts)!};
}
test('independent approver verifies both signatures and mapped rows before exact registration',async()=>{
  const f=setup(),input=f.input();
  assert.deepEqual(await f.run(input),{status:'registered',generation:'42'});
  assert.equal(f.count(),1);
  const c=f.calls.find(c=>c.sql.includes('admin_audit_register_publication'))!;
  assert.ok(c);assert.equal(c.params?.[2],'42');assert.equal(c.params?.[3],f.opts.publisherRole);
  assert.equal(c.params?.[4],f.opts.keyId);assert.deepEqual(JSON.parse(String(c.params?.[6])),input.window);
  assert.deepEqual(JSON.parse(String(c.params?.[7])),input.attestation);assert.equal(c.params?.[8],270);
  assert.ok(f.calls.findIndex(c=>c.sql.includes('from audit_log'))<f.calls.indexOf(c));
  assert.ok(!f.calls.some(c=>c.sql.includes('admin_audit_publish_disabled')));
});
test('publisher login, wrong DB, replica and read-only mode denied before source',async()=>{
  for(const first of [caller,{...approver,db:'other'},{...approver,primary:false},{...approver,read_only:'on'}]){
    const f=setup({first});assert.deepEqual(await f.run(f.input()),{status:'unavailable'});
    assert.ok(!f.calls.some(c=>c.sql.includes('from audit_log')));
  }
});
test('missing signature, stale approval or altered evidence never register',async()=>{
  const f=setup(),i=f.input();i.approval.signature='0'.repeat(128);
  assert.deepEqual(await f.run(i),{status:'unavailable'});
  for(const o of [{raw:[]},{raw:[{...raw,at_ms:'151'}]},{first:{...approver,now_ms:'270'}}]){
    const g=setup(o);assert.deepEqual(await g.run(g.input()),{status:'unavailable'});
    assert.ok(!g.calls.some(c=>c.sql.includes('admin_audit_register_publication')));
  }
});
test('last connection and clock checks deny dispatch',async()=>{
  for(const last of [{...approver,backend_pid:1235},{...approver,now_ms:'219'},{...approver,now_ms:'270'},
    {...approver,effective:'runtime'}]){
    const f=setup({last});assert.deepEqual(await f.run(f.input()),{status:'unavailable'});
    assert.ok(!f.calls.some(c=>c.sql.includes('admin_audit_register_publication')));
  }
});
test('nonreplaceable approval conflict, invalid return and commit failure',async()=>{
  for(const [o,expected] of [[{result:null},{status:'conflict'}],[{result:{approved_generation:'43'}},{status:'unavailable'}],
    [{commitFails:true},{status:'unavailable'}]] as const){
    const f=setup(o);assert.deepEqual(await f.run(f.input()),expected);assert.equal(f.count(),1);
  }
});
test('distinct roles and explicit offline configuration required',()=>{
  const f=setup();
  for(const o of [null,{...f.opts,approverRole:f.opts.publisherRole},{...f.opts,approverRole:'bad role'},
    {...f.opts,sandbox:true},{...f.opts,enabled:false}])assert.equal(create(f.db,o),null);
  assert.equal(create({...f.db,driver:'mini'},f.opts),null);assert.equal(f.count(),0);
});
