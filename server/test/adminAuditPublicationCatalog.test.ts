import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {createAdminAuditPublicationCatalog as create} from '../src/services/adminAuditPublicationCatalog.ts';
import {publicationFunctions,publicationRoleKinds,publicationColumns,publicationKeys,publicationCheckCounts,
  publicationColumnGrants,type PublicationRoles} from '../src/services/adminAuditPublicationCatalogManifest.ts';
const roles=Object.fromEntries(publicationRoleKinds.map((k,i)=>[k,'audit_role_'+i])) as PublicationRoles;
const opts={enabled:true,sandbox:false,roles};
const good={roles:true,tables:true,columns:true,keys:true,checks:true,privileges:true,guards:true};
const sql=readFileSync(new URL('../../docs/sql/admin_audit_publication.sql',import.meta.url),'utf8');
function rows(){
  return publicationFunctions.map(f=>{
    const start=sql.indexOf('create function public.'+f.name+'(');
    const begin=sql.indexOf('as $$',start)+5,end=sql.indexOf('$$;',begin);
    const guard=f.caller===null;
    return {signature:'public.'+f.name+'('+f.args+')',name:f.name,body:sql.slice(begin,end),
      owner:roles[f.owner],language:'plpgsql',kind:'f',definer:!guard,volatility:'v',returns:guard?'trigger':'record',
      returns_set:!guard,strict:false,leakproof:false,parallel:'u',config:[guard?'search_path=pg_catalog':'search_path=pg_catalog, pg_temp'],
      defaults:0,variadic:'0',output:f.output,output_type:guard?null:f.output==='matches'?'bool':'text',allowed:true,overloads:1};
  });
}
function fixture(o:{catalog?:unknown;functions?:unknown;caller?:unknown;fail?:boolean;commitFails?:boolean}={}){
  const calls:{sql:string;params?:unknown[]}[]=[];let tx=0;
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      calls.push({sql,params});if(o.fail)throw Error('private');
      return (sql.includes('p.prosrc')?o.functions??rows():[]) as T[];
    },
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});
      return (sql.includes('session_user::text')?o.caller??{login:roles.auditor,effective:roles.auditor,primary:true}:o.catalog??good) as T;
    }
  };
  const db:Db={...q,driver:'pg',exec:async()=>{throw Error('no write');},close:async()=>{},
    tx:async cb=>{tx++;const result=await cb(q);if(o.commitFails)throw Error('commit');return result;}};
  return {db,calls,count:()=>tx,run:create(db,opts)};
}
test('pinned function source bytes match actual candidate SQL',()=>{
  const actual=rows();
  publicationFunctions.forEach((f,i)=>assert.equal(createHash('sha256').update(actual[i].body).digest('hex'),f.digest));
});
test('exact manifest covers three new tables, 23 columns and nine keys',()=>{
  assert.equal(publicationColumns.length,23);assert.equal(publicationKeys.length,9);
  assert.deepEqual(publicationCheckCounts.map(c=>c.n),[0,0,6]);
  assert.equal(publicationColumns.filter(c=>c.has_default).length,3);
  assert.ok(!publicationColumnGrants.some(g=>['publisher','approver','auditor'].includes(g.role_kind)));
  assert.ok(!publicationColumnGrants.some(g=>g.role_kind==='runtime'&&g.table_name.includes('publication')));
});
test('one read-only primary snapshot, fixed catalog and function inventory',async()=>{
  const f=fixture();assert.deepEqual(await f.run(),{status:'checks_passed'});assert.equal(f.count(),1);
  assert.equal(f.calls[0].sql,'set transaction isolation level repeatable read read only');
  const c=f.calls.find(c=>c.sql.includes('expected_roles'))!;
  assert.ok(c);assert.equal((c.params?.[1] as string[]).length,7);
  assert.equal(JSON.parse(String(c.params?.[3])).length,23);
  assert.equal(JSON.parse(String(c.params?.[4])).length,9);
  const fn=f.calls.at(-1)!;assert.equal(JSON.parse(String(fn.params?.[0])).length,5);
});
test('each failed category blocks, including exact function source and metadata',async()=>{
  for(const k of Object.keys(good))assert.deepEqual(await fixture({catalog:{...good,[k]:false}}).run(),{status:'blocked',groups:[k]});
  for(const patch of [{body:'tampered'},{owner:roles.publisher},{allowed:false},{overloads:2},{definer:false},
    {output:'other'},{output_type:'int8'},{config:['search_path=public']},{defaults:1}]){
    const fns=rows();Object.assign(fns[1],patch);
    assert.deepEqual(await fixture({functions:fns}).run(),{status:'blocked',groups:['functions']});
  }
});
test('malformed or duplicate catalog responses and DB failures fail closed',async()=>{
  for(const catalog of [{},{...good,roles:'true'}])assert.deepEqual(await fixture({catalog}).run(),{status:'unavailable'});
  const fns=rows();for(const functions of [[],[fns[0],...fns.slice(0,4)],fns.map((r,i)=>i===0?{...r,signature:'other'}:r)])
    assert.deepEqual(await fixture({functions}).run(),{status:'unavailable'});
  assert.deepEqual(await fixture({fail:true}).run(),{status:'unavailable'});
  assert.deepEqual(await fixture({commitFails:true}).run(),{status:'unavailable'});
});
test('distinct validated roles, primary exact auditor identity and explicit enablement required',async()=>{
  const f=fixture();
  for(const o of [null,{...opts,enabled:false},{...opts,sandbox:true},{...opts,roles:{...roles,publisher:roles.approver}}])
    assert.deepEqual(await create(f.db,o)(),{status:'unavailable'});
  assert.deepEqual(await create({...f.db,driver:'mini'},opts)(),{status:'unavailable'});assert.equal(f.count(),0);
  for(const caller of [{login:roles.publisher,effective:roles.auditor,primary:true},{login:roles.auditor,effective:roles.auditor,primary:false}]){
    const g=fixture({caller});assert.deepEqual(await g.run(),{status:'unavailable'});
    assert.ok(!g.calls.some(c=>c.sql.includes('expected_roles')));
  }
});
test('catalog query includes role membership, effective grants, PUBLIC ACL and exact trigger binding',async()=>{
  const f=fixture();await f.run();const c=f.calls.find(c=>c.sql.includes('expected_roles'))!.sql;
  for(const s of ['pg_auth_members','has_column_privilege','WITH GRANT OPTION','aclexplode','a.grantee=0',
    'pg_rewrite','relrowsecurity','pg_get_expr','except all','to_regprocedure(e.signature)','g.tgenabled'])
    assert.ok(c.includes(s),s);
});
