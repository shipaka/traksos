import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db} from '../src/db/index.ts';
import {Router,HttpError,type Ctx} from '../src/http/router.ts';
import {registerMiniReportAnnotationRoutes,type MiniAnnotationRouteOptions} from '../src/services/miniReportAnnotationRoutes.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const root='/api/mini/private-reports/'+id(2);
const key='a'.repeat(64),hash=createHash('sha256').update(key).digest('hex');
function setup(){
  const state={enabled:true,sandbox:false,rate:true,account:true,preflight:true,calls:[] as string[]};
  const db={driver:'pg',async tx(){throw new Error('transaction should not be reached');}} as unknown as Db;
  const opts:MiniAnnotationRouteOptions={
    enabled:()=>state.enabled,sandboxInstance:()=>state.sandbox,
    async rateAllowed(v){assert.equal(v.credentialHash,hash);state.calls.push('rate:'+v.action);return state.rate;},
    async resolveAccount(h){assert.equal(h,hash);state.calls.push('account');return state.account?{ownerId:id(1),accountId:id(3)}:null;},
    servicesFor(v){assert.deepEqual(v,{credentialHash:hash,ownerId:id(1),accountId:id(3)});state.calls.push('services');
      // Deliberately never exercise actual DB in these boundary tests.
      return {} as ReturnType<MiniAnnotationRouteOptions['servicesFor']>;},
    async uploadPreflight(v){assert.equal(v.reportId,id(2));state.calls.push('preflight');return state.preflight;},
    async processPhoto(){state.calls.push('processor');return null;},
  };
  const router=new Router();registerMiniReportAnnotationRoutes(router,db,opts);
  async function call(method:string,path:string,body:unknown={},credential:unknown=key){
    const m=router.match(method,path);assert.ok(m);assert.equal(m.route.auth,false);
    return m.route.handler({params:m.params,body,headers:{'x-mini-subscription-key':credential},ip:'127.0.0.1'} as unknown as Ctx);
  }
  return {state,db,opts,router,call};
}
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
const photo={photoId:id(4),mediaType:'image/png',base64:Buffer.alloc(1200).toString('base64')};
test('candidate registers five distinct Mini scoped routes',()=>{
  const h=setup();
  for(const [m,p] of [['POST','/annotations'],['GET','/annotations'],['POST','/annotation-photos'],
    ['GET','/annotation-photos/'+id(4)],['DELETE','/annotation-photos/'+id(4)]])assert.ok(h.router.match(m,root+p));
});
test('disabled, sandbox, non-PG and invalid credential fail before providers',async()=>{
  for(const patch of [{enabled:false},{sandbox:true}]){
    const h=setup();Object.assign(h.state,patch);await assert.rejects(h.call('GET',root+'/annotations'),status(404));
    assert.deepEqual(h.state.calls,[]);
  }
  const h=setup();await assert.rejects(h.call('GET',root+'/annotations',{},['bad']),status(404));
  h.db.driver='mini';await assert.rejects(h.call('GET',root+'/annotations'),status(404));
  assert.deepEqual(h.state.calls,[]);
});
test('rate denial precedes account lookup and unknown account is unavailable',async()=>{
  const h=setup();h.state.rate=false;await assert.rejects(h.call('GET',root+'/annotations'),status(429));
  assert.deepEqual(h.state.calls,['rate:history']);
  const g=setup();g.state.account=false;await assert.rejects(g.call('GET',root+'/annotations'),status(404));
  assert.deepEqual(g.state.calls,['rate:history','account']);
});
test('append rejects path/body mismatch and client principal fields',async()=>{
  const h=setup(),b={reportId:id(9),operationId:id(4),comment:'test',observedAt:100};
  await assert.rejects(h.call('POST',root+'/annotations',b),status(400));
  await assert.rejects(h.call('POST',root+'/annotations',{...b,reportId:id(2),actorId:id(1)}),status(400));
});
test('upload rejects client evidence and oversized payload before processing',async()=>{
  const h=setup();
  await assert.rejects(h.call('POST',root+'/annotation-photos',{...photo,evidence:{}}),status(400));
  await assert.rejects(h.call('POST',root+'/annotation-photos',{...photo,base64:'a'.repeat(800001)}),status(400));
  assert.ok(!h.state.calls.includes('processor'));assert.ok(!h.state.calls.includes('preflight'));
});
test('upload denied by preflight never invokes decoder',async()=>{
  const h=setup();h.state.preflight=false;
  await assert.rejects(h.call('POST',root+'/annotation-photos',photo),status(404));
  assert.deepEqual(h.state.calls,['rate:upload','account','services','preflight']);
});
test('noncanonical base64 and processor failure do not reach DB',async()=>{
  const h=setup();
  await assert.rejects(h.call('POST',root+'/annotation-photos',{...photo,base64:'a=== '}),status(400));
  assert.ok(!h.state.calls.includes('processor'));
  await assert.rejects(h.call('POST',root+'/annotation-photos',photo),status(400));
  assert.ok(h.state.calls.includes('processor'));
});
test('bad photo path cannot reach file/revoke service',async()=>{
  const h=setup();
  await assert.rejects(h.call('GET',root+'/annotation-photos/not-uuid'),status(404));
  await assert.rejects(h.call('DELETE',root+'/annotation-photos/not-uuid'),status(404));
});
