import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditFunctionIntegrity as create} from '../src/services/adminAuditFunctionIntegrity.ts';
const opts={enabled:true,sandbox:false,controlRole:'audit_control_test'};
function body(file:string,name:string){
  const sql=readFileSync(new URL('../../docs/sql/'+file+'.sql',import.meta.url),'utf8');
  const found=sql.match(new RegExp('create function (?:public\\.)?'+name+'\\([\\s\\S]*?\\bas \\$\\$([\\s\\S]*?)\\$\\$;','i'));
  if(!found)throw Error('Missing fixture source '+name);
  return found[1];
}
function row(name:string,file:string,definer=false,volatility='v'){
  return {signature:'public.'+name+(definer?'(text,uuid,uuid,bigint,text)':'()'),
    body:body(file,name),language:'plpgsql',kind:'f',definer,volatility,returns:definer?'record':'trigger',
    returns_set:definer,strict:false,leakproof:false,parallel:'u',config:[definer?'search_path=pg_catalog, pg_temp':'search_path=pg_catalog']};
}
const good=()=>[row('admin_audit_control_guard','admin_audit_control_guard'),
  row('admin_audit_control_receipt_immutable','admin_audit_control_guard'),
  row('admin_audit_revoke','admin_audit_control_revoker',true),
  row('admin_audit_reconcile','admin_audit_control_receipt_read',true,'s')];
function fixture(rows:unknown=good(),caller:unknown={login:opts.controlRole,effective:opts.controlRole,primary:true}){
  let count=0;const sqls:string[]=[];let fail=false;
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{sqls.push(sql);if(fail)throw Error('internal');return (sql.includes('from unnest')?rows:[]) as T[];},
    async one<T>():Promise<T|null>{return caller as T|null;}
  };
  const db:Db={...q,driver:'pg',exec:async()=>{},close:async()=>{},tx:async fn=>{count++;return fn(q);}};
  return {db,run:create(db,opts),sqls,count:()=>count,fail:()=>{fail=true;}};
}
test('candidate SQL bodies match pinned digest and fixed metadata',async()=>{
  const f=fixture();assert.deepEqual(await f.run(),{status:'checks_passed'});
  assert.equal(f.sqls[0],'set transaction isolation level repeatable read read only');
  assert.ok(f.sqls.at(-1)?.includes('to_regprocedure'));
});
test('a whitespace-only source change or missing function fails closed',async()=>{
  const rows=good();rows[0].body+=' ';rows[2].body='';
  assert.deepEqual(await fixture(rows).run(),{status:'blocked',functions:['admin_audit_control_guard','admin_audit_revoke']});
});
test('definer, volatility, search path, strictness and return metadata are checked',async()=>{
  for(const patch of [{definer:false},{volatility:'s'},{config:['search_path=public, pg_catalog']},
    {strict:true},{returns_set:false},{returns:'text'},{leakproof:true},{parallel:'s'}]){
    const rows=good();Object.assign(rows[2],patch);
    assert.deepEqual(await fixture(rows).run(),{status:'blocked',functions:['admin_audit_revoke']});
  }
});
test('duplicate, missing or unexpected signatures are unavailable',async()=>{
  const rows=good();
  for(const bad of [rows.slice(1),[rows[0],rows[0],rows[2],rows[3]],rows.map((r,i)=>i===0?{...r,signature:'public.other()'}:r)]){
    assert.deepEqual(await fixture(bad).run(),{status:'unavailable'});
  }
});
test('primary and exact dedicated session required; disabled/sandbox do not query',async()=>{
  for(const caller of [{login:opts.controlRole,effective:'runtime',primary:true},{login:opts.controlRole,effective:opts.controlRole,primary:false}]){
    assert.deepEqual(await fixture(good(),caller).run(),{status:'unavailable'});
  }
  const f=fixture();
  for(const o of [null,{...opts,enabled:false},{...opts,sandbox:true},{...opts,controlRole:'bad role'}]){
    assert.deepEqual(await create(f.db,o)(),{status:'unavailable'});
  }
  assert.equal(f.count(),0);
});
test('SQL failure returns only generic unavailable',async()=>{
  const f=fixture();f.fail();assert.deepEqual(await f.run(),{status:'unavailable'});
});
