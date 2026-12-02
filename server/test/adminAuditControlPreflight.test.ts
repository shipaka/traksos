import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditControlPreflight as create,type AuditControlPreflightOptions} from '../src/services/adminAuditControlPreflight.ts';
const opts:AuditControlPreflightOptions={enabled:true,sandbox:false,controlRole:'audit_control_test',
  revokerOwnerRole:'audit_revoker_owner',readerOwnerRole:'audit_reader_owner'};
const good={primary:true,roles:true,schema:true,tables:true,functions:true,definer_privileges:true,guards:true};
function fixture(row:unknown=good){
  const calls:Array<{sql:string;params?:unknown[]}>=[];let login=opts.controlRole,effective=opts.controlRole,fail=false,transactions=0;
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{calls.push({sql});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});if(fail)throw Error('private database details');
      if(sql.includes('session_user::text as login'))return {login,effective} as T;
      if(sql.includes('expected_roles'))return row as T|null;
      throw Error('unexpected SQL');
    }
  };
  const db:Db={...q,driver:'pg',exec:async()=>{},close:async()=>{},tx:async fn=>{transactions++;return fn(q);}};
  return {db,calls,run:create(db,opts),role:(l:string,e:string)=>{login=l;effective=e;},fail:()=>{fail=true;},count:()=>transactions};
}
test('checks passing is not activation; single catalog snapshot with exact role parameters',async()=>{
  const f=fixture();assert.deepEqual(await f.run(),{status:'checks_passed'});
  assert.equal(f.calls[0]?.sql,'set transaction read only');
  assert.equal(f.calls[1]?.sql,'set local search_path = pg_catalog, pg_temp');
  const query=f.calls.at(-1);
  assert.deepEqual(query?.params,[opts.controlRole,opts.revokerOwnerRole,opts.readerOwnerRole]);
  assert.ok(query?.sql.includes('has_any_column_privilege'));
  assert.ok(query?.sql.includes('aclexplode'));
  assert.ok(query?.sql.includes('pg_auth_members'));
});
test('each failed category blocks readiness, in fixed order',async()=>{
  for(const key of Object.keys(good)){
    assert.deepEqual(await fixture({...good,[key]:false}).run(),{status:'blocked',checks:[key]});
  }
  assert.deepEqual(await fixture({...good,roles:false,tables:false,functions:false}).run(),
    {status:'blocked',checks:['roles','tables','functions']});
});
test('missing or malformed catalog results never pass',async()=>{
  for(const row of [null,{}, {...good,primary:'true'}, {...good,tables:null}]){
    assert.deepEqual(await fixture(row).run(),{status:'unavailable'});
  }
});
test('session login and effective role must both match offline control login',async()=>{
  const f=fixture();
  for(const pair of [['runtime',opts.controlRole],[opts.controlRole,'runtime']]){
    f.role(pair[0],pair[1]);assert.deepEqual(await f.run(),{status:'unavailable'});
  }
  assert.ok(!f.calls.some(c=>c.sql.includes('expected_roles')));
});
test('disabled, sandbox, malformed or duplicate roles and mini driver do not begin transaction',async()=>{
  const f=fixture();
  for(const o of [null,{...opts,enabled:false},{...opts,sandbox:true},{...opts,controlRole:'bad role'},
    {...opts,readerOwnerRole:opts.revokerOwnerRole}]){
    assert.deepEqual(await create(f.db,o)(),{status:'unavailable'});
  }
  assert.deepEqual(await create({...f.db,driver:'mini'},opts)(),{status:'unavailable'});
  assert.equal(f.count(),0);
});
test('database exceptions disclose no underlying details',async()=>{
  const f=fixture();f.fail();assert.deepEqual(await f.run(),{status:'unavailable'});
});

test('preflight checks both membership directions, column privilege matrix and guard identity',async()=>{
  const f=fixture();await f.run();
  const sql=f.calls.at(-1)?.sql??'';
  assert.ok(sql.includes('m.member=r.oid or m.roleid=r.oid'));
  assert.ok(sql.includes('column_policy'));
  assert.ok(sql.includes("p.privilege||' WITH GRANT OPTION'"));
  assert.ok(sql.includes("g.tgenabled in ('O','A')"));
  assert.ok(sql.includes('g.tgtype::integer=e.trigger_type'));
  assert.ok(sql.includes('a.grantee<>f.proowner'));
});
test('missing additional catalog fields cannot be mistaken for successful old preflight',async()=>{
  const {definer_privileges:_,guards:__,...old}=good;
  assert.deepEqual(await fixture(old).run(),{status:'unavailable'});
  assert.deepEqual(await fixture({...good,definer_privileges:false,guards:false}).run(),
    {status:'blocked',checks:['definer_privileges','guards']});
});
