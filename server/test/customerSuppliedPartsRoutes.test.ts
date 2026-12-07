import assert from 'node:assert/strict';
import test from 'node:test';
import {Router,type AuthUser,type AuthedCtx} from '../src/http/router.ts';
import {registerCustomerSuppliedPartsRoutes} from '../src/http/customerSuppliedPartsRoutes.ts';
import type {CustomerSuppliedPartsStore} from '../src/services/customerSuppliedPartsStore.ts';
import {sha256} from '../src/util.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const token='a'.repeat(43),orderId=id(1);
const user:AuthUser={id:id(2),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const view={scopeEpoch:id(3),assignmentEpoch:null,revision:0,listRevision:0,items:[],reviews:[],canReplace:true,canReview:false};
const command={action:'replace',scopeEpoch:id(3),requestId:id(4),expectedRevision:0,items:[]};
function setup(){
  let enabled=true,admitted=true,live:AuthUser|null=user,authCalls=0,denyAfter=Infinity,reads=0,writes=0;
  let result:unknown=view;
  const router=new Router();
  const store={async read(a:any,o:string){assert.equal(a.sessionHash,sha256(token));assert.equal(o,orderId);reads++;return result;},
    async execute(){writes++;return {recordedRevision:1,duplicate:false};}} as unknown as CustomerSuppliedPartsStore;
  registerCustomerSuppliedPartsRoutes(router,{async authenticate(t){assert.equal(t,token);return ++authCalls>=denyAfter?null:live;}},store,
    {enabled:()=>enabled,async admit(){return admitted;}});
  async function call(method:string,patch:Partial<AuthedCtx>={}){
    const matched=router.match(method,'/api/orders/'+orderId+'/customer-parts')!;
    const ctx={params:matched.params,headers:{authorization:'Bearer '+token},user,query:new URLSearchParams(),rawBody:JSON.stringify(command),body:command,...patch} as AuthedCtx;
    return matched.route.handler(ctx);
  }
  return {call,counts:()=>[reads,writes],disable:()=>{enabled=false;},deny:()=>{admitted=false;},
    setUser:(u:AuthUser|null)=>{live=u;},setResult:(v:unknown)=>{result=v;},revokeOnSecond:()=>{denyAfter=authCalls+2;}};
}
test('disabled gate and rejected budget never touch store',async()=>{
  const s=setup();s.disable();await assert.rejects(s.call('GET'));assert.deepEqual(s.counts(),[0,0]);
  const t=setup();t.deny();await assert.rejects(t.call('POST'));assert.deepEqual(t.counts(),[0,0]);
});
test('reject noncanonical bearer, mismatched actor and query parameters',async()=>{
  const s=setup();
  await assert.rejects(s.call('GET',{headers:{authorization:'Bearer '+token+' '}}));
  await assert.rejects(s.call('GET',{user:{...user,id:id(9)}}));
  await assert.rejects(s.call('GET',{query:new URLSearchParams('actor=other')}));
  assert.deepEqual(s.counts(),[0,0]);
});
test('current role gates strict commands and sanitized read DTO',async()=>{
  const s=setup();
  assert.deepEqual(await s.call('GET'),view);
  await assert.rejects(s.call('POST',{body:{...command,actorId:id(9)}}));
  await assert.rejects(s.call('POST',{body:{...command,items:[{id:id(8),price:5}]}}));
  assert.deepEqual(await s.call('POST'),{recordedRevision:1,duplicate:false});
  s.setResult({...view,clientId:id(2)});await assert.rejects(s.call('GET'));
  assert.deepEqual(s.counts(),[2,1]);
});
test('deny role mismatch and post-operation revoked session',async()=>{
  const s=setup();s.setUser({...user,roles:['master']});
  await assert.rejects(s.call('POST'));assert.deepEqual(s.counts(),[0,0]);
  const t=setup();t.revokeOnSecond();await assert.rejects(t.call('GET'));assert.deepEqual(t.counts(),[1,0]);
  const w=setup();w.revokeOnSecond();await assert.rejects(w.call('POST'));assert.deepEqual(w.counts(),[0,1]);
});
test('body limit before write',async()=>{
  const s=setup();await assert.rejects(s.call('POST',{rawBody:'x'.repeat(100001)}));assert.deepEqual(s.counts(),[0,0]);
});
