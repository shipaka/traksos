import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leaseQuote,type QuoteContext} from '../../web/src/screens/consultSpecialtyQuoteView.ts';
import {ConsultSpecialtyConsentFlow,decodePendingConsent,type ConsentFlowDeps,type PendingConsent,type ReviewedTerms,type ReceiptScope} from '../../web/src/screens/consultSpecialtyConsentFlow.ts';

const actor='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',quoteId='00000000-0000-4000-8000-000000000004',orderId='00000000-0000-4000-8000-000000000005';
const scope:ReceiptScope={actorId:actor,clientId:owner};
const context:QuoteContext={actorId:actor,sessionMarker:'session-a',generation:'form-a',vehicleId:vehicle,specialty:'electric'};
const raw={kind:'quote',quoteId,vehicleId:vehicle,specialty:'electric',tariffRevision:'r1',total:95000,issuedAt:1000,expiresAt:11000};
const lease=leaseQuote(raw,context,900,1200,100,400,200)!;
const terms:ReviewedTerms={context,scope,quoteId,termsRevision:'full-terms-r1',approved:true};
function fixture(){
  let pending:PendingConsent|null=null,current:ReviewedTerms|null=terms,session:string|null='session-a',liveScope:ReceiptScope|null=scope;
  let active=true,wall=1200,mono=400,reply:unknown={kind:'recorded',orderId},fail=false,reserveFail=false;
  let afterReserve=()=>{},afterPost=()=>{};
  const posts:{path:string;body:unknown}[]=[];
  const d:ConsentFlowDeps={
    journal:{async reserve(p,revision){assert.equal(revision,terms.termsRevision);if(pending)return false;pending=structuredClone(p);afterReserve();if(reserveFail)throw new Error('ambiguous reserve');return true;},async read(){return structuredClone(pending);}},
    currentTerms:()=>current,currentReceiptScope:()=>liveScope,sessionMarker:()=>session,active:()=>active,wallNow:()=>wall,monoNow:()=>mono,
    async post(path,body){posts.push({path,body});afterPost();if(fail)throw new Error('network');return reply;}
  };
  return {d,posts,flow:new ConsultSpecialtyConsentFlow(d,true),get pending(){return pending;},
    setTerms:(x:ReviewedTerms|null)=>{current=x;},setSession:(x:string|null)=>{session=x;},setScope:(x:ReceiptScope|null)=>{liveScope=x;},
    setActive:(x:boolean)=>{active=x;},setWall:(x:number)=>{wall=x;},setMono:(x:number)=>{mono=x;},setReply:(x:unknown)=>{reply=x;},
    fail:()=>{fail=true;},restore:()=>{fail=false;},failReserve:()=>{reserveFail=true;},
    onReserve:(fn:()=>void)=>{afterReserve=fn;},onPost:(fn:()=>void)=>{afterPost=fn;}};
}
test('consent requires enable, explicit checkbox and complete current terms',async()=>{
  const f=fixture();
  assert.deepEqual(await new ConsultSpecialtyConsentFlow(f.d).submit(lease,terms,true,200),{kind:'blocked'});
  assert.deepEqual(await f.flow.submit(lease,terms,false,200),{kind:'blocked'});
  f.setTerms(null);
  assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'blocked'});
  assert.equal(f.pending,null);assert.equal(f.posts.length,0);
});
test('exact quote proof is reserved before one explicit consent POST',async()=>{
  const f=fixture();
  f.onPost(()=>assert.equal(f.pending?.body.quoteId,quoteId));
  assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'recorded',orderId});
  assert.deepEqual(f.posts,[{path:'/api/consult/specialty/consent',body:{vehicleId:vehicle,quoteId,specialty:'electric',tariffRevision:'r1',total:95000,accepted:true,termsRevision:'full-terms-r1'}}]);
  assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'blocked'});
  assert.equal(f.posts.length,1);assert.ok(f.pending);
});
test('failed or unknown consent never submits again and only receipt recovers',async()=>{
  const f=fixture();f.fail();
  assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'unknown'});
  f.restore();
  assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'blocked'});
  assert.deepEqual(await f.flow.recover(),{kind:'recorded',orderId});
  assert.deepEqual(f.posts.map(x=>x.path),['/api/consult/specialty/consent','/api/consult/specialty/receipt']);
  assert.deepEqual(f.posts[0].body,{...(f.posts[1].body as object),termsRevision:'full-terms-r1'});
});
test('unavailable, malformed or unknown results retain the unresolved fence',async()=>{
  for(const reply of [{kind:'unavailable'},{kind:'unknown'},{kind:'recorded',orderId:'invalid'},{kind:'recorded',orderId,paid:true}]){
    const f=fixture();f.setReply(reply);
    assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'unknown'});
    assert.deepEqual(await f.flow.recover(),{kind:'unknown'});
    assert.ok(f.pending);assert.equal(f.posts.length,2);
  }
});
test('expired quote and changed complete terms block consent before reservation',async()=>{
  const f=fixture();f.setMono(10000);assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'blocked'});
  const g=fixture();g.setTerms({...terms,termsRevision:'r2'});
  assert.deepEqual(await g.flow.submit(lease,terms,true,200),{kind:'blocked'});
  assert.equal(f.pending,null);assert.equal(g.pending,null);
});
test('revocation after journal reservation leaves unknown without sending',async()=>{
  const f=fixture();f.onReserve(()=>f.setSession('session-b'));
  assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'unknown'});
  assert.equal(f.posts.length,0);assert.ok(f.pending);
  const g=fixture();g.failReserve();
  assert.deepEqual(await g.flow.submit(lease,terms,true,200),{kind:'unknown'});assert.equal(g.posts.length,0);
});
test('in-flight account change suppresses disclosure; same owner and actor recover after login',async()=>{
  const f=fixture();f.onPost(()=>f.setSession('session-b'));
  assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'unknown'});
  f.onPost(()=>{});f.setTerms(null);f.setWall(30000);
  assert.deepEqual(await f.flow.recover(),{kind:'recorded',orderId});
  f.setScope({actorId:actor,clientId:vehicle});
  assert.deepEqual(await f.flow.recover(),{kind:'unknown'});assert.equal(f.posts.length,2);
});
test('one local operation at a time even before durable reservation completes',async()=>{
  const f=fixture();const first=f.flow.submit(lease,terms,true,200);
  assert.deepEqual(await f.flow.submit(lease,terms,true,200),{kind:'blocked'});
  assert.deepEqual(await f.flow.recover(),{kind:'blocked'});
  assert.deepEqual(await first,{kind:'recorded',orderId});assert.equal(f.posts.length,1);
});
test('receipt proof refuses cross-scope or extra persisted credential fields',async()=>{
  const f=fixture();await f.flow.submit(lease,terms,true,200);
  assert.ok(decodePendingConsent(f.pending,scope));
  assert.equal(decodePendingConsent({...f.pending,token:'secret'},scope),null);
  assert.equal(decodePendingConsent(f.pending,{actorId:owner,clientId:owner}),null);
});
