import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerStoServiceCatalogRoutes} from '../src/http/stoServiceCatalogRoutes.ts';
import {decodeCatalogView,projectCatalogForQuote,parseCatalogRubles,catalogDraft,filterCatalogDraft,
  upsertCatalogDraft,archiveCatalogDraft,makeCatalogReplace,type CatalogOwnerScope} from '../../web/src/screens/stoServiceCatalogEditorModel.ts';

const actorId='12345678-1234-4234-8234-123456789abc',centerId='22345678-1234-4234-8234-123456789abc';
const itemId='32345678-1234-4234-8234-123456789abc',bookingId='42345678-1234-4234-8234-123456789abc';
const prefix='/api/sto-service-catalog/'+centerId;
const scope:CatalogOwnerScope={actorId,centerId,sessionEpoch:'s1',authorityEpoch:'a1'};
const item={id:itemId,name:'Диагностика',unit:'час',category:'work' as const,grossUnitKopecks:12000,tax:{kind:'unknown' as const},active:true};
const cmd={expectedVersion:0,requestKey:'catalog-request-001',items:[item]};
function ctx(role='service',body:unknown=cmd,query='',header='Bearer test-token'):Ctx{
  return {user:{id:actorId,roles:[role],phone:'',name:null,status:'active',owner_id:null},
    req:{headers:{authorization:header}},params:{centerId},query:new URLSearchParams(query),body,rawBody:JSON.stringify(body),
    headers:{},ip:'127.0.0.1'} as unknown as Ctx;
}
function fixture(budget=true,live=true){
  const calls:string[]=[];
  const db={driver:'pg',async one(){calls.push('scope');return {ok:live};},
    async tx(_fn:(q:Queryable)=>unknown){calls.push('tx');throw Error('unexpected transaction');}} as unknown as Db;
  const r=new Router();registerStoServiceCatalogRoutes(r,db,{enabled:true,budget:{async consume(id,op){
    assert.equal(id,actorId);calls.push(op);return budget;
  }}});
  return {r,db,calls};
}
async function invoke(r:Router,method:string,suffix:string,c:Ctx){
  const m=r.match(method,prefix+suffix);assert.ok(m);return m.route.handler(c);
}
test('catalog routes default off and missing budget fails closed',()=>{
  const {db}=fixture(),r=new Router();
  registerStoServiceCatalogRoutes(r,db);
  assert.equal(r.match('GET',prefix+'/current'),null);
  assert.throws(()=>registerStoServiceCatalogRoutes(r,db,{enabled:true}));
  assert.equal(r.match('POST',prefix+'/replace'),null);
});
test('wrong role, bearer, query, revision injection and excess size rejected before database',async()=>{
  const {r,calls}=fixture();
  await assert.rejects(invoke(r,'GET','/current',ctx('client')),{status:403});
  await assert.rejects(invoke(r,'GET','/current',ctx('service',{},'','Basic x')),{status:403});
  await assert.rejects(invoke(r,'GET','/current',ctx('service',{},'centerId='+centerId)),{status:400});
  await assert.rejects(invoke(r,'POST','/replace',ctx('service',{...cmd,items:[{...item,revision:'9'}]})),{status:400});
  const large=ctx();large.rawBody=' '.repeat(900001);
  await assert.rejects(invoke(r,'POST','/replace',large),{status:400});
  assert.deepEqual(calls,[]);
});
test('budget and live ownership fence deny access before catalog transaction',async()=>{
  const a=fixture(false),b=fixture(true,false);
  await assert.rejects(invoke(a.r,'POST','/replace',ctx()),{status:429});
  await assert.rejects(invoke(b.r,'GET','/current',ctx()),{status:403});
  assert.deepEqual(a.calls,['service-catalog-write']);assert.deepEqual(b.calls,['service-catalog-read','scope']);
});
test('empty authorized catalog and revocation after transaction',async()=>{
  let reads=0,revoked=false;
  const q={async one(sql:string){
    if(sql.includes('from users'))return {id:actorId};
    if(sql.includes('from service_centers'))return {owner_id:actorId};
    if(sql.includes('from sessions'))return {ok:1};
    if(sql.includes('from sto_service_catalog_revisions'))return null;
    throw Error('unexpected query');
  }} as unknown as Queryable;
  const db={driver:'pg',async one(){reads++;return {ok:!revoked||reads===1};},
    async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as unknown as Db;
  const r=new Router();registerStoServiceCatalogRoutes(r,db,{enabled:true,budget:{async consume(){return true;}}});
  assert.deepEqual(await invoke(r,'GET','/current',ctx()),{centerId,kind:'none'});
  revoked=true;reads=0;
  await assert.rejects(invoke(r,'GET','/current',ctx()),{status:403});
});
const raw={centerId,kind:'catalog',revision:'2',fingerprint:'a'.repeat(64),items:[{...item,revision:'1'}]};
test('catalog decode and projection to exact quote scope; stale or foreign denied',()=>{
  const v=decodeCatalogView(raw,scope,100),quoteScope={...scope,bookingId,side:'station' as const};
  assert.equal(projectCatalogForQuote(v,quoteScope,101).revision,'2');
  assert.throws(()=>projectCatalogForQuote(v,{...quoteScope,authorityEpoch:'a2'},101));
  assert.throws(()=>projectCatalogForQuote(v,quoteScope,30100));
  assert.throws(()=>decodeCatalogView({...raw,centerId:bookingId},scope,100));
  assert.throws(()=>decodeCatalogView({...raw,items:[{...item,revision:'3'}]},scope,100));
});
test('integer ruble input and searchable draft; archive cannot be silently removed or reused',()=>{
  assert.equal(parseCatalogRubles('123,45'),12345);assert.equal(parseCatalogRubles('0.01'),1);
  for(const s of ['1.001','-1','1e3','90071992547410'])assert.throws(()=>parseCatalogRubles(s));
  const view=decodeCatalogView(raw,scope,100),draft=catalogDraft(view);
  assert.equal(filterCatalogDraft(draft,'диаг','work',false).length,1);
  const archived=archiveCatalogDraft(draft,itemId);
  assert.equal(filterCatalogDraft(archived,'','all',false).length,0);
  assert.throws(()=>upsertCatalogDraft(archived,item));
  assert.throws(()=>makeCatalogReplace(scope,view,101,[],'catalog-request-002',true));
  const body=makeCatalogReplace(scope,view,101,archived,'catalog-request-002',true);
  assert.equal(body.items[0].active,false);assert.equal(body.expectedVersion,2);
});
test('draft write contains no server revision or fingerprint; freshness and confirmation mandatory',()=>{
  const view=decodeCatalogView(raw,scope,100);
  const draft=upsertCatalogDraft(catalogDraft(view),{...item,grossUnitKopecks:15000});
  const body=makeCatalogReplace(scope,view,101,draft,'catalog-request-002',true);
  assert.deepEqual(body.items,[{...item,grossUnitKopecks:15000}]);
  assert.throws(()=>makeCatalogReplace(scope,view,30100,draft,'catalog-request-002',true));
  assert.throws(()=>makeCatalogReplace(scope,view,101,draft,'catalog-request-002',false));
  assert.throws(()=>makeCatalogReplace(scope,view,101,catalogDraft(view),'catalog-request-002',true));
});

test('receipt route separately opt-in, separate budget and malformed command fence',async()=>{
  const {db}=fixture(),r=new Router();
  registerStoServiceCatalogRoutes(r,db,{enabled:true,budget:{async consume(){return true;}}});
  assert.equal(r.match('POST',prefix+'/receipt'),null);
  const a=new Router();let calls=0;
  registerStoServiceCatalogRoutes(a,db,{enabled:true,budget:{async consume(){throw Error('wrong budget');}},
    receipt:{authority:{async authorize(){throw Error('unexpected history read');}},budget:{async consume(){calls++;return false;}}}});
  await assert.rejects(invoke(a,'POST','/receipt',ctx('service',{...cmd,unexpected:true})),{status:400});
  assert.equal(calls,0);
  await assert.rejects(invoke(a,'POST','/receipt',ctx()),{status:429});assert.equal(calls,1);
});
test('receipt route performs read-only missing lookup and fences late live revocation',async()=>{
  let reads=0,revoked=false,checks=0;
  const q={async one(sql:string){
    if(sql.includes('from users'))return {id:actorId};
    if(sql.includes('from service_centers'))return {owner_id:actorId};
    if(sql.includes('from sessions'))return {ok:1};
    if(sql.includes('from sto_service_catalog_revisions'))return null;
    throw Error('unexpected query');
  },async query(){throw Error('write not permitted');}} as unknown as Queryable;
  const db={driver:'pg',async one(){reads++;return {ok:!revoked||reads===1};},
    async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as unknown as Db;
  const r=new Router();registerStoServiceCatalogRoutes(r,db,{enabled:true,budget:{async consume(){throw Error('wrong budget');}},
    receipt:{authority:{async authorize(){checks++;return true;}},budget:{async consume(){return true;}}}});
  assert.deepEqual(await invoke(r,'POST','/receipt',ctx()),{kind:'not_observed',centerId});
  assert.equal(checks,2);
  revoked=true;reads=0;
  await assert.rejects(invoke(r,'POST','/receipt',ctx()),{status:403});
});
