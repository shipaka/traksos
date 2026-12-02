import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {Router,HttpError,type AuthUser,type Ctx} from '../src/http/router.ts';
import {sha256} from '../src/util.ts';
import {receivingDigest} from '../src/services/shopReceivingStore.ts';
import {registerShopStockReturnRoutes,SHOP_STOCK_RETURN_APPEND,SHOP_STOCK_RETURN_RECEIPT,
  type ShopStockReturnHttpGate} from '../src/http/shopStockReturnRoutes.ts';
import type {ShopStockReturnComposition} from '../src/services/shopStockReturnComposition.ts';
import type {ShopStockReturnReceipt} from '../src/services/shopStockReturnReceipt.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'fixture',name:null,roles:['client'],status:'active',owner_id:null};
const input={scope:{organizationId:id(2),skuId:id(3)},stock:{eventId:id(4),expectedVersion:2,
  action:{kind:'supplier_returned',stockReceiptEventId:id(5),returnRef:id(6),quantity:1,reason:'Возврат'}},
  receiving:{orderId:id(7),requestId:id(8),expectedVersion:1,legalScope:'legal-1',authorityRevision:'acl-1',
    observation:{kind:'return',receiptLineId:id(9),quantity:1,observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[id(10)]}}};
const applied={orderId:id(7),receivingEventId:id(8),receivingVersion:2,stockEventId:id(4),stockVersion:3};
const positive={status:'confirmed' as const,...applied};
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
type Mode='ok'|'deny'|'wrong-grant'|'admit-error'|'revoked-before'|'revoked-after-write'|'revoked-after-read'|
  'append-error'|'bad-ack'|'receipt-error'|'no-receipt'|'wrong-receipt'|'extra-data';
function fixture(mode:Mode='ok',enabled=true,driver:'pg'|'mini'='pg'){
  const router=new Router(),trace:string[]=[];let checks=0;
  const db={driver} as Db;
  const gate:ShopStockReturnHttpGate={
    admit:async(a,auth,cmd,scope)=>{
      assert.equal(a,actor);assert.equal(auth,'Bearer fixture');
      assert.equal(scope.requestDigest,receivingDigest(cmd));assert.equal(scope.sessionDigest,sha256('fixture'));
      trace.push('admit:'+scope.operation);
      if(mode==='admit-error')throw Error('private data');
      if(mode==='deny')return null;
      return {...scope,generation:'g1',permitted:true,...(mode==='wrong-grant'?{actorId:id(99)}:{})};
    },
    recheck:async(_a,_auth,_cmd,scope)=>{
      checks++;trace.push('check');
      if((mode==='revoked-before'&&checks===1)||(mode==='revoked-after-write'&&checks===2)||
        (mode==='revoked-after-read'&&checks===3))return {...scope,generation:'g2',permitted:true};
      return {...scope,generation:'g1',permitted:true};
    }
  };
  const composition:Pick<ShopStockReturnComposition,'append'>={append:async()=>{
    trace.push('append');if(mode==='append-error')throw Error('secret database details');
    return mode==='bad-ack'?{...applied,stockEventId:id(99)}:applied;
  }};
  const receipt:Pick<ShopStockReturnReceipt,'inspect'>={inspect:async()=>{
    trace.push('receipt');if(mode==='receipt-error')throw Error('private source');
    if(mode==='no-receipt')return {status:'unresolved'};
    if(mode==='wrong-receipt')return {...positive,receivingVersion:3};
    if(mode==='extra-data')return {...positive,secret:'never disclose'};
    return positive;
  }};
  const registered=registerShopStockReturnRoutes(router,db,{enabled,gate,composition,receipt});
  const context=(delta:Partial<Ctx>={}):Ctx=>({user:actor,params:{},query:new URLSearchParams(),body:input,
    rawBody:JSON.stringify(input),headers:{authorization:'Bearer fixture','content-type':'application/json'},
    ip:'fixture',req:{} as Ctx['req'],...delta});
  const invoke=async(path=SHOP_STOCK_RETURN_APPEND,delta:Partial<Ctx>={})=>{
    const route=router.match('POST',path);assert.ok(route);assert.equal(route.route.auth,true);
    return route.route.handler(context(delta));
  };
  return {router,registered,trace,invoke};
}
test('not registered by default, on mini or missing required providers',()=>{
  for(const f of [fixture('ok',false),fixture('ok',true,'mini')]){
    assert.equal(f.registered,false);assert.equal(f.router.match('POST',SHOP_STOCK_RETURN_APPEND),null);
  }
  assert.equal(registerShopStockReturnRoutes(new Router(),{driver:'pg'} as Db,{enabled:true}),false);
});
test('single explicit append, positive-only receipt and final disclosure gate',async()=>{
  const f=fixture();assert.deepEqual(await f.invoke(),positive);
  assert.deepEqual(f.trace,['admit:append','check','append','check','receipt','check']);
  assert.equal(f.router.match('GET',SHOP_STOCK_RETURN_RECEIPT),null);
});
test('manual receipt never dispatches stock mutation',async()=>{
  const f=fixture();assert.deepEqual(await f.invoke(SHOP_STOCK_RETURN_RECEIPT),positive);
  assert.deepEqual(f.trace,['admit:receipt','check','receipt','check']);
});
test('malformed transport, token, body or quantities fail before admission',async()=>{
  const f=fixture();
  for(const delta of [{user:null},{headers:{authorization:'Bearer a,b','content-type':'application/json'}},
    {query:new URLSearchParams('id=1')},{body:{...input,extra:true}},
    {body:{...input,stock:{...input.stock,action:{...input.stock.action,quantity:2}}}}])
    await assert.rejects(f.invoke(SHOP_STOCK_RETURN_APPEND,delta));
  await assert.rejects(f.invoke(SHOP_STOCK_RETURN_APPEND,{rawBody:'x'.repeat(65537)}),status(413));
  await assert.rejects(f.invoke(SHOP_STOCK_RETURN_APPEND,{headers:{authorization:'Bearer fixture','content-type':'text/plain'}}),status(415));
  assert.deepEqual(f.trace,[]);
});
test('admission denial, wrong scope or generation cannot dispatch',async()=>{
  for(const mode of ['deny','wrong-grant','admit-error'] as const){
    const f=fixture(mode);await assert.rejects(f.invoke(),status(mode==='admit-error'?503:403));
    assert.equal(f.trace.includes('append'),false);
  }
  const f=fixture('revoked-before');assert.deepEqual(await f.invoke(),{status:'unresolved'});
  assert.equal(f.trace.includes('append'),false);
});
test('after dispatch all errors and mismatched acknowledgements are unresolved, no repeat',async()=>{
  for(const mode of ['append-error','bad-ack','revoked-after-write','receipt-error','no-receipt',
    'wrong-receipt','extra-data','revoked-after-read'] as const){
    const f=fixture(mode);assert.deepEqual(await f.invoke(),{status:'unresolved'});
    assert.equal(f.trace.filter(x=>x==='append').length,1);
  }
});
test('receipt error and unconfirmed result cannot expose details or trigger append',async()=>{
  for(const mode of ['receipt-error','no-receipt','wrong-receipt','extra-data'] as const){
    const f=fixture(mode);assert.deepEqual(await f.invoke(SHOP_STOCK_RETURN_RECEIPT),{status:'unresolved'});
    assert.equal(f.trace.includes('append'),false);
  }
});
