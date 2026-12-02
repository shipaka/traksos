import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HttpPendingConsultJournal,createHttpConsultConsentFlow,PENDING_RESERVE_PATH,PENDING_READ_PATH} from '../../web/src/screens/consultSpecialtyPendingJournal.ts';
import {leaseQuote,type QuoteContext} from '../../web/src/screens/consultSpecialtyQuoteView.ts';
import type {PendingConsent,ReviewedTerms,ReceiptScope} from '../../web/src/screens/consultSpecialtyConsentFlow.ts';
const actor='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',quoteId='00000000-0000-4000-8000-000000000004',orderId='00000000-0000-4000-8000-000000000005';
const scope:ReceiptScope={actorId:actor,clientId:owner};
const proof:PendingConsent={scope,body:{vehicleId:vehicle,quoteId,specialty:'electric',tariffRevision:'r1',total:95000,accepted:true}};
const context:QuoteContext={actorId:actor,sessionMarker:'s1',generation:'g1',vehicleId:vehicle,specialty:'electric'};
const terms:ReviewedTerms={context,scope,quoteId,termsRevision:'terms-r1',approved:true};
const lease=leaseQuote({kind:'quote',quoteId,vehicleId:vehicle,specialty:'electric',tariffRevision:'r1',total:95000,issuedAt:1000,expiresAt:11000},context,900,1200,100,400,200)!;
function fixture(){
  let current:ReceiptScope|null=scope,session='s1',active=true,stored=false,reply:unknown=undefined,termsNow:ReviewedTerms|null=terms;
  let after=(p:string)=>{};
  const calls:{path:string;body:unknown}[]=[];
  const deps={
    currentReceiptScope:()=>current,sessionMarker:()=>session,active:()=>active,currentTerms:()=>termsNow,wallNow:()=>1200,monoNow:()=>400,
    async post(path:string,body:unknown){
      calls.push({path,body});after(path);
      if(reply!==undefined)return reply;
      if(path===PENDING_RESERVE_PATH){if(stored)return {kind:'unknown'};stored=true;return {kind:'reserved'};}
      if(path===PENDING_READ_PATH)return stored?{kind:'pending',proof}:{kind:'unknown'};
      if(path==='/api/consult/specialty/consent'||path==='/api/consult/specialty/receipt')return {kind:'recorded',orderId};
      throw new Error('unexpected path');
    }
  };
  return {deps,calls,journal:new HttpPendingConsultJournal(deps,true),
    session:(x:string)=>{session=x;},scope:(x:ReceiptScope|null)=>{current=x;},active:(x:boolean)=>{active=x;},
    reply:(x:unknown)=>{reply=x;},after:(fn:(p:string)=>void)=>{after=fn;},noTerms:()=>{termsNow=null;}};
}
test('default-off and invalid local scope do not send or save credentials',async()=>{
  const f=fixture(),off=new HttpPendingConsultJournal(f.deps);
  assert.equal(await off.reserve(proof,'terms-r1'),false);assert.equal(await off.read(scope),null);
  f.scope(null);assert.equal(await f.journal.reserve(proof,'terms-r1'),false);
  assert.equal(f.calls.length,0);
});
test('exact reservation request excludes scope and preserves revision',async()=>{
  const f=fixture();assert.equal(await f.journal.reserve(proof,'terms-r1'),true);
  assert.deepEqual(f.calls,[{path:PENDING_RESERVE_PATH,body:{...proof.body,termsRevision:'terms-r1'}}]);
  await assert.rejects(f.journal.reserve(proof,'terms-r1'),/reservation_unknown/);
});
test('unknown, malformed and extra reservation fields never imply no commit',async()=>{
  for(const reply of [{kind:'unknown'},{kind:'reserved',extra:true},null,{}]){
    const f=fixture();f.reply(reply);await assert.rejects(f.journal.reserve(proof,'terms-r1'),/reservation_unknown/);
  }
});
test('session replacement after reservation suppresses acknowledgement',async()=>{
  const f=fixture();f.after(()=>f.session('s2'));
  await assert.rejects(f.journal.reserve(proof,'terms-r1'),/reservation_unknown/);
  assert.equal(f.calls.length,1);
});
test('read uses empty body, strictly scoped proof and no revision',async()=>{
  const f=fixture();await f.journal.reserve(proof,'terms-r1');
  assert.deepEqual(await f.journal.read(scope),proof);
  assert.deepEqual(f.calls[1],{path:PENDING_READ_PATH,body:{}});
  f.reply({kind:'pending',proof:{...proof,scope:{actorId:owner,clientId:owner}}});assert.equal(await f.journal.read(scope),null);
  f.reply({kind:'pending',proof:{...proof,body:{...proof.body,termsRevision:'terms-r1'}}});assert.equal(await f.journal.read(scope),null);
});
test('in-flight recovery invalidation suppresses proof',async()=>{
  const f=fixture();await f.journal.reserve(proof,'terms-r1');f.after(()=>f.active(false));
  assert.equal(await f.journal.read(scope),null);
});
test('composed flow sends reserve then consent once, reconstructs only receipt after fresh login',async()=>{
  const f=fixture(),flow=createHttpConsultConsentFlow(f.deps,true);
  assert.deepEqual(await flow.submit(lease,terms,true,200),{kind:'recorded',orderId});
  assert.deepEqual(f.calls,[{path:PENDING_RESERVE_PATH,body:{...proof.body,termsRevision:'terms-r1'}},{path:'/api/consult/specialty/consent',body:{...proof.body,termsRevision:'terms-r1'}}]);
  assert.deepEqual(await flow.submit(lease,terms,true,200),{kind:'unknown'});
  f.session('s2');f.noTerms();
  const next=createHttpConsultConsentFlow(f.deps,true);
  assert.deepEqual(await next.recover(),{kind:'recorded',orderId});
  assert.deepEqual(f.calls.slice(-2),[{path:PENDING_READ_PATH,body:{}},{path:'/api/consult/specialty/receipt',body:proof.body}]);
  assert.equal(f.calls.filter(x=>x.path==='/api/consult/specialty/consent').length,1);
});
