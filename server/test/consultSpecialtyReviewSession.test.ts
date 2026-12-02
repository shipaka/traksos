import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ConsultSpecialtyReviewSession,type ReviewGrant} from '../../web/src/screens/consultSpecialtyReviewSession.ts';
const actor='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',id='00000000-0000-4000-8000-000000000004';
const grant:ReviewGrant={scope:{actorId:actor,clientId:owner},sessionMarker:'s',generation:'g',vehicleId:vehicle,specialties:[{id:'electric',name:'Электрика'}],
  skewMs:0,methods:['invoice'],offers:{clientOfferId:actor,privacyOfferId:owner,clientLabel:'Оферта v1',privacyLabel:'Согласие v1'}};
const quote={kind:'quote',quoteId:id,vehicleId:vehicle,specialty:'electric',tariffRevision:'r1',total:95000,issuedAt:1000,expiresAt:2000};
const draft={description:'Synthetic',problem:null,paymentMethod:'invoice' as const};
const terms={...quote,kind:'terms',...draft,termsRevision:'consult-terms:'+'a'.repeat(64),vehicle:{id:vehicle,brand:'Truck',model:null,year:2020},clientOfferId:actor,privacyOfferId:owner};
function fixture(){
  let g:ReviewGrant|null=grant,wall=1000,mono=10,active=true,result:unknown=terms;
  const paths:string[]=[];
  let deferred:((x:unknown)=>void)|null=null,delay=false,signal:AbortSignal|null=null;
  const s=new ConsultSpecialtyReviewSession({grant:()=>g,active:()=>active,wall:()=>wall,mono:()=>mono,
    async post(path,body,abort){paths.push(path);signal=abort;if(delay)return new Promise(r=>{deferred=r;});return path.endsWith('/quote')?quote:result;}});
  return {s,paths,change:()=>{g={...grant,generation:'g2'};},expire:()=>{wall=2000;mono=1010;},result:(x:unknown)=>{result=x;},
    delay:()=>{delay=true;},finish:(x:unknown)=>{deferred?.(x);},get signal(){return signal;},off:()=>{active=false;}};
}
test('quote then exact review; no checkout capability or automatic purchase',async()=>{
  const f=fixture();await f.s.quote('electric');assert.equal(f.s.snapshot().lease?.quote.total,95000);
  await f.s.review(draft);assert.equal(f.s.snapshot().terms?.total,95000);
  assert.deepEqual(f.paths,['/api/consult/specialty/quote','/api/consult/specialty/terms']);
  assert.equal(Object.hasOwn(f.s.snapshot().terms!,'approved'),false);
});
test('changed offer reference or unavailable payment method cannot expose review',async()=>{
  const f=fixture();await f.s.quote('electric');
  await f.s.review({...draft,paymentMethod:'online'});assert.equal(f.paths.length,1);
  f.result({...terms,clientOfferId:id});await f.s.review(draft);assert.equal(f.s.snapshot().terms,null);
});
test('invalidation aborts in-flight review and suppresses late response',async()=>{
  const f=fixture();await f.s.quote('electric');f.delay();
  const task=f.s.review(draft);f.s.invalidate();assert.equal(f.signal?.aborted,true);
  f.finish(terms);await task;assert.equal(f.s.snapshot().terms,null);assert.equal(f.s.snapshot().lease,null);
});
test('new session generation or expiry removes visible quote and terms',async()=>{
  const f=fixture();await f.s.quote('electric');await f.s.review(draft);f.change();assert.equal(f.s.snapshot().terms,null);
  const g=fixture();await g.s.quote('electric');await g.s.review(draft);g.expire();assert.equal(g.s.snapshot().terms,null);
});
