import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {createIncidentBatchStoragePreflight,type IncidentBatchStoragePolicy} from '../src/services/incidentBatchStoragePreflight.ts';
import {incidentBatchFunctionManifest as functions,incidentBatchTableManifest as tables,incidentBatchTriggerManifest as triggers} from '../src/services/incidentBatchControlManifest.ts';
const scope={ownerId:'11111111-1111-1111-1111-111111111111',deploymentId:'22222222-2222-2222-2222-222222222222'};
const p:IncidentBatchStoragePolicy={...scope,enabled:true,database:'traksos',runtime:{login:'batch_runtime',oid:'10001'},
  operator:{login:'batch_operator',oid:'10002'},controlOwner:{login:'batch_control',oid:'10003'}};
const r=p.runtime.oid,o=p.operator.oid,c=p.controlOwner.oid;
const acl=(grantee:string,privileges:readonly string[])=>privileges.map(privilege=>({grantee,privilege,grantable:false}));
function fixture(){
  const ctx={database:p.database,login:p.runtime.login,effective:p.runtime.login,primary:true,isolation:'read committed',
    replication:'origin',schemaOwner:c,databaseOwner:'10004',schemaAcl:[...acl(r,['USAGE']),...acl(o,['USAGE'])]};
  const roles=[p.runtime,p.operator,p.controlOwner].map(x=>({...x,canlogin:x.oid!==c,unsafe:false,member:false}));
  const fs=functions.map(f=>({...f,owner:c,config:['search_path=pg_catalog'],kind:'f',
    acl:[...acl(r,f.runtime?['EXECUTE']:[]),...acl(o,f.operator?['EXECUTE']:[])]}));
  const ts=tables.map(t=>({...t,owner:c,kind:'r',rls:false,forced:false,columnAcl:false,validConstraints:true,validIndexes:true,
    runtime:[...t.runtime] as string[],operator:[] as string[],acl:acl(r,t.runtime)}));
  const seq=['batch_events_id_seq','grants_serial_id_seq'].map(name=>({name,owner:c,acl:[] as ReturnType<typeof acl>,runtime:false,operator:false}));
  const tr=triggers.map(t=>({...t,schema:'incident_batch_control',enabled:'O',args:0,conditional:false,internal:false}));
  let legacy=false,queries=0;
  const q={one:async(sql:string)=>{queries++;if(sql.includes('pg_namespace n'))return ctx;if(sql.includes('public.audit_log'))return {present:legacy};throw Error('unexpected');},
    query:async(sql:string)=>{queries++;if(sql.includes('from pg_catalog.pg_roles r'))return roles;
      if(sql.includes('from pg_catalog.pg_proc p'))return fs;if(sql.includes('from pg_catalog.pg_trigger g'))return tr;
      if(sql.includes("t.relkind='S'"))return seq;if(sql.includes('from pg_catalog.pg_class t'))return ts;throw Error('unexpected');}} as unknown as Queryable;
  return {q,ctx,roles,fs,ts,seq,tr,legacy:()=>{legacy=true;},queries:()=>queries};
}
test('exact candidate fixture passes catalog-only preflight',async()=>{
  const f=fixture();assert.equal(await createIncidentBatchStoragePreflight(p)!(f.q,scope),true);assert.equal(f.queries(),7);
});
test('disabled, invalid pins and foreign deployment fail before querying',async()=>{
  const f=fixture();assert.equal(createIncidentBatchStoragePreflight(undefined),null);
  assert.equal(createIncidentBatchStoragePreflight({...p,operator:p.runtime}),null);
  assert.equal(await createIncidentBatchStoragePreflight(p)!(f.q,{...scope,ownerId:scope.deploymentId}),false);assert.equal(f.queries(),0);
});
test('unsafe role membership and public schema privileges fail closed',async()=>{
  const f=fixture();f.roles[0]!.member=true;
  assert.equal(await createIncidentBatchStoragePreflight(p)!(f.q,scope),false);
  const g=fixture();g.ctx.schemaAcl.push(...acl('0',['CREATE']));
  assert.equal(await createIncidentBatchStoragePreflight(p)!(g.q,scope),false);
});
test('changed function source or broad execute privilege is rejected',async()=>{
  const f=fixture();Object.assign(f.fs[0]!,{source:'replacement'});
  assert.equal(await createIncidentBatchStoragePreflight(p)!(f.q,scope),false);
  const g=fixture();g.fs[0]!.acl.push(...acl('0',['EXECUTE']));
  assert.equal(await createIncidentBatchStoragePreflight(p)!(g.q,scope),false);
});
test('missing table, column ACL, extra table privilege or invalid index rejects',async()=>{
  for(const kind of ['missing','column','privilege','index']){
    const f=fixture();if(kind==='missing')f.ts.pop();if(kind==='column')f.ts[0]!.columnAcl=true;
    if(kind==='privilege')f.ts[0]!.runtime.push('DELETE');if(kind==='index')f.ts[0]!.validIndexes=false;
    assert.equal(await createIncidentBatchStoragePreflight(p)!(f.q,scope),false);
  }
});
test('sequence access, disabled trigger and legacy history reject',async()=>{
  const f=fixture();f.seq[0]!.runtime=true;assert.equal(await createIncidentBatchStoragePreflight(p)!(f.q,scope),false);
  const g=fixture();g.tr[0]!.enabled='D';assert.equal(await createIncidentBatchStoragePreflight(p)!(g.q,scope),false);
  const h=fixture();h.legacy();assert.equal(await createIncidentBatchStoragePreflight(p)!(h.q,scope),false);
});
test('catalog exceptions and wrong effective user are denied',async()=>{
  const f=fixture();f.ctx.effective='other';assert.equal(await createIncidentBatchStoragePreflight(p)!(f.q,scope),false);
  const q={one:async()=>{throw Error('catalog unavailable');}} as unknown as Queryable;
  assert.equal(await createIncidentBatchStoragePreflight(p)!(q,scope),false);
});
