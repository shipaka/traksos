import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerStoCatalogQuoteRoutes} from '../src/http/stoCatalogQuoteRoutes.ts';

const actorId='12345678-1234-4234-8234-123456789abc';
const bookingId='22345678-1234-4234-8234-123456789abc';
const centerId='32345678-1234-4234-8234-123456789abc';
const prefix='/api/sto-repair-revisions/'+bookingId+'/catalog';
const provider=async()=>{throw Error('catalog must not be accessed');};
function fixture(allowBudget=true,allowScope=true){
  const calls:string[]=[];
  const db={
    driver:'pg',
    async one(sql:string,params:unknown[]){
      calls.push('scope');
      assert.match(sql,/sessions/);
      assert.equal(params[1],actorId);
      assert.equal(params[2],bookingId);
      assert.equal(params[3],centerId);
      return {ok:allowScope};
    },
    async tx(_fn:(q:Queryable)=>unknown){calls.push('transaction');throw Error('unexpected transaction');},
  } as unknown as Db;
  const r=new Router();
  registerStoCatalogQuoteRoutes(r,db,{enabled:true,provider,budget:{async consume(id,op){
    assert.equal(id,actorId);calls.push(op);return allowBudget;
  }}});
  return {r,db,calls};
}
function ctx(role:string,body:unknown={},query='',header:string|undefined='Bearer example-token'):Ctx{
  return {user:{id:actorId,roles:[role],phone:'',name:null,status:'active',owner_id:null},
    req:{headers:{authorization:header}},params:{bookingId},query:new URLSearchParams(query),body,
    rawBody:JSON.stringify(body),headers:{},ip:'127.0.0.1'} as unknown as Ctx;
}
async function invoke(r:Router,method:string,suffix:string,c:Ctx){
  const match=r.match(method,prefix+suffix);
  assert.ok(match);
  return match.route.handler(c);
}
const submission={centerId,version:1,catalogRevision:'r1',lines:[
  {itemId:'work1',itemRevision:'i1',quantityMilli:1000}],requestKey:'catalog-request-001'};

test('catalog routes default off and incomplete dependencies fail before registration',()=>{
  const {db}=fixture(),r=new Router();
  registerStoCatalogQuoteRoutes(r,db);
  assert.equal(r.match('GET',prefix+'/customer/current'),null);
  assert.throws(()=>registerStoCatalogQuoteRoutes(r,db,{enabled:true,provider}));
  assert.equal(r.match('POST',prefix+'/station/submit'),null);
});
test('wrong role or malformed bearer denied before budget and database',async()=>{
  const {r,calls}=fixture();
  await assert.rejects(invoke(r,'POST','/station/submit',ctx('client',submission)),{status:403});
  await assert.rejects(invoke(r,'GET','/customer/current',ctx('client',{},'centerId='+centerId,'Basic token')),{status:403});
  assert.deepEqual(calls,[]);
});
test('client prices, actor spoofing, and extra fields rejected before lookup',async()=>{
  const {r,calls}=fixture();
  for(const payload of [{...submission,actorId},{...submission,lines:[{...submission.lines[0],grossUnitKopecks:1}]},
    {...submission,centerId:'invalid'},{...submission,lines:[]}]){
    await assert.rejects(invoke(r,'POST','/station/submit',ctx('service',payload)),{status:400});
  }
  assert.deepEqual(calls,[]);
});
test('read query rejects duplicate center, extra filters and missing scope',async()=>{
  const {r,calls}=fixture();
  for(const query of ['', 'centerId='+centerId+'&centerId='+centerId,'centerId='+centerId+'&actorId='+actorId]){
    await assert.rejects(invoke(r,'GET','/customer/current',ctx('client',{},query)),{status:400});
  }
  assert.deepEqual(calls,[]);
});
test('durable budget rejection does not load booking or invoke catalog',async()=>{
  const {r,calls}=fixture(false);
  await assert.rejects(invoke(r,'POST','/station/submit',ctx('service',submission)),{status:429});
  assert.deepEqual(calls,['catalog-submit']);
});
test('foreign booking or expired scope stops read and write before transaction',async()=>{
  const {r,calls}=fixture(true,false);
  await assert.rejects(invoke(r,'GET','/customer/current',ctx('client',{},'centerId='+centerId)),{status:403});
  await assert.rejects(invoke(r,'POST','/station/submit',ctx('service',submission)),{status:403});
  await assert.rejects(invoke(r,'POST','/customer/decide',ctx('client',{centerId,version:1,fingerprint:'a'.repeat(64),decision:'accepted'})),{status:403});
  assert.deepEqual(calls,['catalog-read','scope','catalog-submit','scope','catalog-decide','scope']);
});
test('oversized command and unsupported payment endpoints are rejected',async()=>{
  const {r,calls}=fixture(),c=ctx('service',submission);
  c.rawBody=' '.repeat(32769);
  await assert.rejects(invoke(r,'POST','/station/submit',c),{status:400});
  assert.equal(r.match('POST',prefix+'/customer/approve-final'),null);
  assert.equal(r.match('POST',prefix+'/station/invoice'),null);
  assert.deepEqual(calls,[]);
});

test('none snapshot is scope-bound and post-transaction revocation suppresses response',async()=>{
  let reads=0,revoked=false;
  const q={
    async one(sql:string){
      if(sql.includes('from users'))return {id:actorId,roles:['client'],owner_id:null};
      if(sql.includes('from service_bookings where'))return {id:bookingId,client_id:actorId,center_id:centerId,status:'diagnostics'};
      if(sql.includes('from sessions'))return {ok:1};
      if(sql.includes('from sto_repair_revisions'))return null;
      throw Error('unexpected query '+sql);
    },
  } as unknown as Queryable;
  const db={driver:'pg',async one(){reads++;return {ok:!revoked||reads===1};},
    async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as unknown as Db;
  const r=new Router();
  registerStoCatalogQuoteRoutes(r,db,{enabled:true,provider,budget:{async consume(){return true;}}});
  assert.deepEqual(await invoke(r,'GET','/customer/current',ctx('client',{},'centerId='+centerId)),
    {centerId,bookingId,bookingStatus:'diagnostics',kind:'none'});
  assert.equal(reads,2);
  reads=0;revoked=true;
  await assert.rejects(invoke(r,'GET','/customer/current',ctx('client',{},'centerId='+centerId)),{status:403});
  assert.equal(reads,2);
});
