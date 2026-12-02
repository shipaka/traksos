import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditSchemaIntegrity as create} from '../src/services/adminAuditSchemaIntegrity.ts';
const opts={enabled:true,sandbox:false,controlRole:'audit_control_test'};
const good={tables:true,columns:true,keys:true,check_constraints:true};
function fixture(row:unknown=good,caller:unknown={login:opts.controlRole,effective:opts.controlRole,primary:true}){
  let count=0,fail=false;
  const calls:Array<{sql:string;params?:unknown[]}>=[];
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{calls.push({sql});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});if(fail)throw Error('private');
      return (sql.includes('session_user::text')?caller:row) as T|null;
    }
  };
  const db:Db={...q,driver:'pg',exec:async()=>{},close:async()=>{},tx:async fn=>{count++;return fn(q);}};
  return {db,run:create(db,opts),calls,count:()=>count,fail:()=>{fail=true;}};
}
test('exact four table contract and nine keys; no caller-selected inventory',async()=>{
  const f=fixture();assert.deepEqual(await f.run(),{status:'checks_passed'});
  assert.equal(f.calls[0]?.sql,'set transaction isolation level repeatable read read only');
  const params=f.calls.at(-1)?.params??[];
  assert.deepEqual(params[0],['admin_audit_trusted_key','admin_audit_control','admin_audit_control_receipt','admin_audit_revoker_binding']);
  const columns=JSON.parse(String(params[1])),keys=JSON.parse(String(params[2]));
  assert.equal(columns.length,24);assert.equal(keys.length,9);
  assert.equal(columns.filter((c:{has_default:boolean})=>c.has_default).length,4);
  assert.deepEqual(keys.find((k:{table_name:string;kind:string})=>k.table_name==='admin_audit_control_receipt'&&k.kind==='u').columns,
    ['deployment','new_generation']);
  assert.deepEqual(JSON.parse(String(params[3])).map((c:{n:number})=>c.n),[3,4,3,0]);
});
test('catalog query includes symmetric comparison and structural guards',async()=>{
  const f=fixture();await f.run();const sql=f.calls.at(-1)?.sql??'';
  for(const s of ['except all','a.attidentity','a.attgenerated','pg_inherits','indisvalid','indisready',
    'indimmediate','confupdtype','confdeltype','confmatchtype','convalidated'])assert.ok(sql.includes(s));
});
test('each failed schema category blocks in stable order',async()=>{
  for(const k of Object.keys(good))assert.deepEqual(await fixture({...good,[k]:false}).run(),{status:'blocked',checks:[k]});
  assert.deepEqual(await fixture({...good,columns:false,keys:false}).run(),{status:'blocked',checks:['columns','keys']});
});
test('malformed or missing catalog response is unavailable',async()=>{
  for(const row of [null,{}, {...good,keys:'true'}, {...good,columns:null}])
    assert.deepEqual(await fixture(row).run(),{status:'unavailable'});
});
test('primary dedicated login required; disabled or sandbox cannot enter transaction',async()=>{
  for(const caller of [{login:'runtime',effective:opts.controlRole,primary:true},
    {login:opts.controlRole,effective:'runtime',primary:true},{login:opts.controlRole,effective:opts.controlRole,primary:false}]){
    const f=fixture(good,caller);assert.deepEqual(await f.run(),{status:'unavailable'});
    assert.ok(!f.calls.some(c=>c.sql.includes('expected_columns')));
  }
  const f=fixture();
  for(const o of [null,{...opts,enabled:false},{...opts,sandbox:true},{...opts,controlRole:'bad role'}])
    assert.deepEqual(await create(f.db,o)(),{status:'unavailable'});
  assert.deepEqual(await create({...f.db,driver:'mini'},opts)(),{status:'unavailable'});
  assert.equal(f.count(),0);
});
test('database exceptions disclose no details',async()=>{
  const f=fixture();f.fail();assert.deepEqual(await f.run(),{status:'unavailable'});
});
