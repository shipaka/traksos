import test from 'node:test';
import assert from 'node:assert/strict';
import {techBaseForRoles} from '../src/domain/techbase.ts';
import {miniFaultYearMatch,resolveMiniSharedFault,MINI_FAULT_REFERENCE_WARNING} from '../src/domain/miniSharedTechBase.ts';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {Router,HttpError} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';

const select={make:'Mercedes-Benz',model:'Actros MP4',ecu:'A3',code:'0BF0E3',version:'r1'};
const id='12345678-1234-4234-8234-123456789abc';

test('range classifier never infers an upper bound or a missing year',()=>{
 for(const year of [2011,2012,2026])assert.equal(miniFaultYearMatch(year,2011),'reference-only');
 assert.equal(miniFaultYearMatch(undefined,2011,2015),'reference-only');
 assert.equal(miniFaultYearMatch(2011,2011,2015),'exact');
 assert.equal(miniFaultYearMatch(2015,2011,2015),'exact');
 assert.equal(miniFaultYearMatch(2000,2011),'not-found');
 assert.equal(miniFaultYearMatch(2016,2011,2015),'not-found');
 assert.equal(miniFaultYearMatch(2016,undefined,2015),'not-found');
 assert.equal(miniFaultYearMatch(2014,undefined,2015),'reference-only');
 for(const bad of [1899,2101,2011.5,NaN])assert.equal(miniFaultYearMatch(bad,2011),'not-found');
 assert.equal(miniFaultYearMatch(undefined,2015,2011),'not-found');
});
test('all 242 current keyed cards are lower-bound-only source references; original warnings remain',()=>{
 const docs=techBaseForRoles(['master'],'master').filter(d=>d.materialDiagnosticKey);
 assert.equal(docs.length,242);
 for(const doc of docs){
  assert.equal(doc.modelYearFrom,2011);assert.equal(doc.modelYearTo,undefined);
  const key={make:doc.vehicleMake!,model:doc.models[0],...doc.materialDiagnosticKey!,version:'r1'};
  for(const year of [undefined,2011,2026]){
   const found=resolveMiniSharedFault(['master'],{...key,year});
   assert.equal(found.kind,'reference-only',doc.id);if(found.kind!=='reference-only')throw Error('Missing reference');
   assert.equal(found.material.id,doc.id);assert.equal(found.material.warning,MINI_FAULT_REFERENCE_WARNING+' '+doc.warning);
  }
  assert.equal(resolveMiniSharedFault(['master'],{...key,year:2000}).kind,'not-found',doc.id);
 }
 assert.equal(resolveMiniSharedFault(['client'],select).kind,'not-found');
 assert.equal(resolveMiniSharedFault(['master'],{...select,model:'Actros MP3',year:2011}).kind,'not-found');
 assert.equal(resolveMiniSharedFault(['master'],{...select,version:'r2',year:2011}).kind,'not-found');
});

// Real route handler and credential/role gate, synthetic DB selects only (no network/production accounts).
function fixture(roles:string[]=['master'],active=true){
 const q:Queryable={query:async()=>{throw Error('unexpected write/query')},one:async<T>(sql:string)=>{
  let value:unknown;
  if(sql.startsWith('select owner_id from mini_subscriptions'))value={owner_id:id};
  else if(sql.startsWith('select id from users'))value={id};
  else if(sql.startsWith('select * from mini_subscriptions'))value={owner_id:id,account_id:id,expires_at:new Date(Date.now()+(active?60000:-60000)),revoked_at:null};
  else if(sql.startsWith('select roles from users'))value={roles};
  else throw Error('unexpected SQL '+sql);
  return value as T;
 }};
 const db={...q,tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
 const router=new Router();registerMiniSubscriptions(router,db);
 const handler=router.match('GET','/api/mini/techbase/fault')!.route.handler;
 return (suffix='',headers:Record<string,string>={'x-mini-subscription-key':'a'.repeat(64)})=>handler({headers,query:new URLSearchParams(new URLSearchParams(select).toString()+suffix)});
}
test('existing API clients get prominent reference warning, optional year strict; credential gates unchanged',async()=>{
 const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED','MINI_TECHBASE_SHARED_ENABLED'];
 const prev=flags.map(k=>[k,process.env[k]] as const);
 flags.forEach(k=>process.env[k]='true');
 try{
  const invoke=fixture();
  const legacy=await invoke() as {matchScope:string,requestedYear:number|null,material:{id:string,warning:string}};
  assert.equal(legacy.matchScope,'reference-only');assert.equal(legacy.requestedYear,null);
  assert.equal(legacy.material.id,'actros-963-cpc-b44-0bf0e3');assert.ok(legacy.material.warning.startsWith(MINI_FAULT_REFERENCE_WARNING+' '));
  const current=await invoke('&year=2011') as typeof legacy;
  assert.equal(current.matchScope,'reference-only');assert.equal(current.requestedYear,2011);
  assert.equal(current.material.warning,legacy.material.warning);
  for(const bad of ['&year=','&year=2011&year=2012','&year=2011.0','&year=1899','&year=2101','&year=%202011','&ecu=A3','&variant=other'])
   await assert.rejects(async()=>invoke(bad),(e:unknown)=>e instanceof HttpError&&e.status===400);
  await assert.rejects(async()=>invoke('&year=2000'),(e:unknown)=>e instanceof HttpError&&e.status===404);
  await assert.rejects(async()=>invoke('',{}),(e:unknown)=>e instanceof HttpError&&e.status===403);
  await assert.rejects(async()=>fixture(['client'])('&year=2011'),(e:unknown)=>e instanceof HttpError&&e.status===403);
  await assert.rejects(async()=>fixture(['master'],false)('&year=2011'),(e:unknown)=>e instanceof HttpError&&e.status===403);
 } finally {for(const [k,v] of prev){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
