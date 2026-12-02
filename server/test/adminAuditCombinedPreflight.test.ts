import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditCombinedPreflight as create} from '../src/services/adminAuditCombinedPreflight.ts';
const opts={enabled:true,sandbox:false,controlRole:'audit_control_test',
  revokerOwnerRole:'audit_revoker_owner',readerOwnerRole:'audit_reader_owner'};
const acl={primary:true,roles:true,schema:true,tables:true,functions:true,definer_privileges:true,guards:true};
const schema={tables:true,columns:true,keys:true,check_constraints:true};
const caller={login:opts.controlRole,effective:opts.controlRole,primary:true,read_only:'on',isolation:'repeatable read',backend_pid:1234};
function fn(name:string,file:string,definer=false,volatility='v'){
  const sql=readFileSync(new URL('../../docs/sql/'+file+'.sql',import.meta.url),'utf8');
  const found=sql.match(new RegExp('create function (?:public\\.)?'+name+'\\([\\s\\S]*?\\bas \\$\\$([\\s\\S]*?)\\$\\$;','i'));
  if(!found)throw Error('Missing fixture '+name);
  return {signature:'public.'+name+(definer?'(text,uuid,uuid,bigint,text)':'()'),
    body:found[1],language:'plpgsql',kind:'f',definer,volatility,returns:definer?'record':'trigger',
    returns_set:definer,strict:false,leakproof:false,parallel:'u',config:[definer?'search_path=pg_catalog, pg_temp':'search_path=pg_catalog']};
}
const goodFunctions=()=>[fn('admin_audit_control_guard','admin_audit_control_guard'),
  fn('admin_audit_control_receipt_immutable','admin_audit_control_guard'),
  fn('admin_audit_revoke','admin_audit_control_revoker',true),
  fn('admin_audit_reconcile','admin_audit_control_receipt_read',true,'s')];
interface FixtureOptions {
  acl?:unknown;schema?:unknown;functions?:unknown;first?:unknown;last?:unknown;
  failAt?:string;failCommit?:boolean;
}
function fixture(o:FixtureOptions={}){
  const calls:string[]=[];let txCount=0,connectionReads=0;
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{
      if(sql.includes('from unnest')&&sql.includes('pg_proc')){
        calls.push('functions');if(o.failAt==='functions')throw Error('private SQL data');
        return (o.functions??goodFunctions()) as T[];
      }
      calls.push(sql);return [];
    },
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      if(sql.includes('session_user::text')){
        calls.push('connection');connectionReads++;
        return (connectionReads===1?o.first??caller:o.last??caller) as T;
      }
      if(sql.includes('expected_roles')){
        calls.push('acl');assert.deepEqual(params,[opts.controlRole,opts.revokerOwnerRole,opts.readerOwnerRole]);
        if(o.failAt==='acl')throw Error('private');
        return (o.acl??acl) as T;
      }
      if(sql.includes('expected_columns')){
        calls.push('schema');if(o.failAt==='schema')throw Error('private');
        return (o.schema??schema) as T;
      }
      throw Error('unexpected query');
    }
  };
  const db:Db={driver:'pg',
    query:async()=>{throw Error('unexpected pool query');},
    one:async()=>{throw Error('unexpected pool read');},
    exec:async()=>{throw Error('unexpected execution');},
    close:async()=>{},
    tx:async cb=>{txCount++;const result=await cb(q);if(o.failCommit)throw Error('commit failed');return result;}};
  return {db,run:create(db,opts),calls,count:()=>txCount};
}
test('real readers compose in one primary read-only transaction and fixed order',async()=>{
  const f=fixture();assert.deepEqual(await f.run(),{status:'checks_passed'});
  assert.equal(f.count(),1);
  assert.deepEqual(f.calls, ['set transaction isolation level repeatable read read only',
    'set local search_path = pg_catalog, pg_temp',"set local statement_timeout = '3000ms'",
    "set local lock_timeout = '1000ms'",'connection','acl','functions','schema','connection']);
});
test('all blocked categories reported without body, role, SQL or evidence details',async()=>{
  const functions=goodFunctions();functions[0].body+=' ';
  const f=fixture({acl:{...acl,guards:false},schema:{...schema,keys:false},functions});
  assert.deepEqual(await f.run(),{status:'blocked',groups:['access_and_guards','function_integrity','schema_integrity']});
});
test('missing or malformed reader result overrides previous blocked findings',async()=>{
  assert.deepEqual(await fixture({acl:{...acl,roles:false},schema:{}}).run(),{status:'unavailable'});
  const f=fixture({functions:[]});
  assert.deepEqual(await f.run(),{status:'unavailable'});assert.ok(!f.calls.includes('schema'));
});
test('cannot start if session, primary, read-only or isolation does not match',async()=>{
  for(const first of [{...caller,login:'other'},{...caller,effective:'runtime'},{...caller,primary:false},
    {...caller,read_only:'off'},{...caller,isolation:'read committed'},{...caller,backend_pid:0}]){
    const f=fixture({first});assert.deepEqual(await f.run(),{status:'unavailable'});assert.ok(!f.calls.includes('acl'));
  }
});
test('final connection fence rejects changed backend, identity or mode',async()=>{
  for(const last of [{...caller,backend_pid:1235},{...caller,primary:false},
    {...caller,effective:'runtime'},{...caller,read_only:'off'}]){
    assert.deepEqual(await fixture({last}).run(),{status:'unavailable'});
  }
});
test('default-off, sandbox, malformed or duplicate roles and mini never begin transaction',async()=>{
  const f=fixture();
  for(const o of [null,{...opts,enabled:false},{...opts,sandbox:true},{...opts,controlRole:'bad role'},
    {...opts,readerOwnerRole:opts.revokerOwnerRole}]){
    assert.deepEqual(await create(f.db,o)(),{status:'unavailable'});
  }
  assert.deepEqual(await create({...f.db,driver:'mini'},opts)(),{status:'unavailable'});assert.equal(f.count(),0);
});
test('any query failure or failed commit returns generic unavailable',async()=>{
  for(const failAt of ['acl','functions','schema'])assert.deepEqual(await fixture({failAt}).run(),{status:'unavailable'});
  assert.deepEqual(await fixture({failCommit:true}).run(),{status:'unavailable'});
});
test('trusted configuration is copied once, not changed by subsequent caller mutation',async()=>{
  const f=fixture(),config={...opts};const run=create(f.db,config);
  config.controlRole='runtime';config.enabled=false;
  assert.deepEqual(await run(),{status:'checks_passed'});
});
