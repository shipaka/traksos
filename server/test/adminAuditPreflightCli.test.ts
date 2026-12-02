import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Db,Queryable} from '../src/db/index.ts';
import {runAdminAuditPreflightCli as run} from '../src/ops/adminAuditPreflightCli.ts';
const env={
  TRAKSOS_AUDIT_OFFLINE_PREFLIGHT:'true',
  TRAKSOS_AUDIT_CONTROL_ROLE:'audit_control_test',
  TRAKSOS_AUDIT_REVOKER_OWNER_ROLE:'audit_revoker_owner',
  TRAKSOS_AUDIT_READER_OWNER_ROLE:'audit_reader_owner',
  TRAKSOS_AUDIT_EXPECTED_DATABASE:'audit_test',
  TRAKSOS_AUDIT_OFFLINE_DATABASE_URL:'postgresql://audit_control_test:fixture%40secret@db.example:5433/audit_test'
};
const unavailable={exitCode:2,report:{status:'unavailable'}};
const acl={primary:true,roles:true,schema:true,tables:true,functions:true,definer_privileges:true,guards:true};
const schema={tables:true,columns:true,keys:true,check_constraints:true};
function fn(name:string,file:string,definer=false,volatility='v'){
  const sql=readFileSync(new URL('../../docs/sql/'+file+'.sql',import.meta.url),'utf8');
  const found=sql.match(new RegExp('create function (?:public\\.)?'+name+'\\([\\s\\S]*?\\bas \\$\\$([\\s\\S]*?)\\$\\$;','i'));
  if(!found)throw Error('Missing fixture '+name);
  return {signature:'public.'+name+(definer?'(text,uuid,uuid,bigint,text)':'()'),
    body:found[1],language:'plpgsql',kind:'f',definer,volatility,returns:definer?'record':'trigger',
    returns_set:definer,strict:false,leakproof:false,parallel:'u',config:[definer?'search_path=pg_catalog, pg_temp':'search_path=pg_catalog']};
}
function fixture(o:{blocked?:boolean;fail?:boolean;closeFail?:boolean;mini?:boolean}={}){
  let opens=0,closes=0,transactions=0;let connection:unknown;
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{
      if(sql.includes('from unnest')&&sql.includes('pg_proc'))return [
        fn('admin_audit_control_guard','admin_audit_control_guard'),
        fn('admin_audit_control_receipt_immutable','admin_audit_control_guard'),
        fn('admin_audit_revoke','admin_audit_control_revoker',true),
        fn('admin_audit_reconcile','admin_audit_control_receipt_read',true,'s')
      ] as T[];
      return [];
    },
    async one<T>(sql:string):Promise<T|null>{
      if(o.fail)throw Error('fixture@secret');
      if(sql.includes('session_user::text'))return {
        login:env.TRAKSOS_AUDIT_CONTROL_ROLE,effective:env.TRAKSOS_AUDIT_CONTROL_ROLE,
        primary:true,read_only:'on',isolation:'repeatable read',backend_pid:1234} as T;
      if(sql.includes('expected_roles'))return {...acl,roles:!o.blocked} as T;
      if(sql.includes('expected_columns'))return schema as T;
      throw Error('unexpected SQL');
    }
  };
  const db:Db={driver:o.mini?'mini':'pg',...q,exec:async()=>{throw Error('no write');},
    close:async()=>{closes++;if(o.closeFail)throw Error('private close');},
    tx:async cb=>{transactions++;return cb(q);}};
  return {open:async (c:unknown)=>{opens++;connection=c;return db;},
    counts:()=>[opens,transactions,closes],connection:()=>connection};
}
test('explicit check calls real T24 and closes dedicated connection',async()=>{
  const f=fixture();assert.deepEqual(await run(env,['--check'],f.open),{exitCode:0,report:{status:'checks_passed'}});
  assert.deepEqual(f.counts(),[1,1,1]);
  assert.deepEqual(f.connection(),{host:'db.example',port:5433,user:'audit_control_test',password:'fixture@secret',database:'audit_test'});
});
test('blocked evidence yields fixed nonzero status with only group labels',async()=>{
  const f=fixture({blocked:true});assert.deepEqual(await run(env,['--check'],f.open),
    {exitCode:1,report:{status:'blocked',groups:['access_and_guards']}});
  assert.deepEqual(f.counts(),[1,1,1]);
});
test('explicit flag, enablement and non-sandbox are mandatory',async()=>{
  const f=fixture();
  for(const args of [[],['--check','--apply'],['--apply']])assert.deepEqual(await run(env,args,f.open),unavailable);
  for(const e of [{...env,TRAKSOS_AUDIT_OFFLINE_PREFLIGHT:'false'},{...env,SANDBOX_INSTANCE:'true'},
    {...env,TRAKSOS_AUDIT_OFFLINE_DATABASE_URL:undefined,DATABASE_URL:env.TRAKSOS_AUDIT_OFFLINE_DATABASE_URL}])
    assert.deepEqual(await run(e,['--check'],f.open),unavailable);
  assert.deepEqual(f.counts(),[0,0,0]);
});
test('reject URL options, wrong user/database, absent password, duplicate role and sandbox target',async()=>{
  const f=fixture(),url=env.TRAKSOS_AUDIT_OFFLINE_DATABASE_URL;
  for(const bad of [url+'?sslmode=disable',url+'#x',url.replace('audit_control_test:','runtime:'),
    url.replace('/audit_test','/other'),url.replace(':fixture%40secret',''),url.replace('postgresql:','https:')])
    assert.deepEqual(await run({...env,TRAKSOS_AUDIT_OFFLINE_DATABASE_URL:bad},['--check'],f.open),unavailable);
  assert.deepEqual(await run({...env,TRAKSOS_AUDIT_READER_OWNER_ROLE:env.TRAKSOS_AUDIT_CONTROL_ROLE},['--check'],f.open),unavailable);
  assert.deepEqual(await run({...env,TRAKSOS_AUDIT_EXPECTED_DATABASE:'sandbox',TRAKSOS_AUDIT_OFFLINE_DATABASE_URL:url.replace('/audit_test','/sandbox')},['--check'],f.open),unavailable);
  assert.deepEqual(f.counts(),[0,0,0]);
});
test('no mini driver fallback and always close after open',async()=>{
  const f=fixture({mini:true});assert.deepEqual(await run(env,['--check'],f.open),unavailable);
  assert.deepEqual(f.counts(),[1,0,1]);
});
test('open, query or close failure redacts all internal details',async()=>{
  assert.deepEqual(await run(env,['--check'],async()=>{throw Error('fixture@secret');}),unavailable);
  for(const o of [{fail:true},{closeFail:true}]){
    const f=fixture(o);assert.deepEqual(await run(env,['--check'],f.open),unavailable);
    assert.deepEqual(f.counts(),[1,1,1]);
  }
});
