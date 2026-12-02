import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Router, type Ctx, type AuthUser } from '../src/http/router.ts';
import { reserveConsultPendingHttp, readConsultPendingHttp, CONSULT_PENDING_RESERVE_PATH, CONSULT_PENDING_READ_PATH, issueConsultQuoteHttp, consentConsultQuoteHttp, receiptConsultQuoteHttp, CONSULT_RECEIPT_PATH, registerConsultSpecialtyQuoteRoutes, CONSULT_QUOTE_PATH, CONSULT_CONSENT_PATH, type ConsultQuoteHttpDeps } from '../src/http/consultSpecialtyQuoteRoutes.ts';
import type { ConsultQuote, ConsultScope } from '../src/domain/consultSpecialtyQuote.ts';
import type { ConsumeResult } from '../src/services/consultSpecialtyQuoteStore.ts';
const owner='00000000-0000-4000-8000-000000000001',driver='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',quoteId='00000000-0000-4000-8000-000000000004',orderId='00000000-0000-4000-8000-000000000005';
const token=Buffer.alloc(32,7).toString('base64url');
const user:AuthUser={id:driver,owner_id:owner,status:'active',roles:['driver'],phone:'+70000000000',name:null};
const request={vehicleId:vehicle,specialty:'electric'};
const consent={...request,quoteId,tariffRevision:'r1',total:95000,accepted:true as const};
const reserved={...consent,termsRevision:'terms-r1'};
function context(body:unknown,override:Partial<Ctx>={}):Ctx{
  return {user,body,req:{headers:{authorization:'Bearer '+token}},query:new URLSearchParams(),rawBody:JSON.stringify(body),...override} as Ctx;
}
function fixture(){
  let current:AuthUser|null=user,authCalls=0,denyAt=Infinity,allowed=true,now=1000,issueCount=0,consumeCount=0;
  let pendingCalls=0,readCalls=0,pendingAllowed=true;
  let result:ConsumeResult={status:'created',orderId},fail=false;
  let patch:Partial<ConsultQuote>={};
  const scopes:ConsultScope[]=[], lanes:string[]=[];
  const d:ConsultQuoteHttpDeps={
    auth:{async authenticate(t){assert.equal(t,token);return ++authCalls>=denyAt?null:current;}},
    async reserve(binding,op){scopes.push(binding.scope);lanes.push(op);assert.match(binding.sessionHash,/^[a-f0-9]{64}$/);assert.notEqual(binding.sessionHash,token);return allowed;},
    async issue(binding,specialty){issueCount++;return {id:quoteId,scope:binding.scope,specialty,tariffRevision:'r1',total:95000,issuedAt:1000,expiresAt:2000,...patch};},
    async consume(binding,c,rev){assert.equal(rev,'terms-r1');consumeCount++;assert.equal(binding.scope.actorId,driver);assert.equal(c.quoteId,quoteId);assert.equal(c.total,95000);if(fail)throw new Error('private db detail');return result;},
    async reservePending(binding,c,rev){pendingCalls++;assert.equal(binding.scope.actorId,driver);assert.equal(c.quoteId,quoteId);assert.equal(rev,'terms-r1');return pendingAllowed;},
    async reservePendingRead(binding){assert.deepEqual(binding.scope,{actorId:driver,clientId:owner});lanes.push('pending_read');return allowed;},
    async readPending(binding){readCalls++;return {scope:binding.scope,body:consent};},
    now:()=>now,
  };
  return {d,scopes,lanes,get issued(){return issueCount;},get consumed(){return consumeCount;},get pending(){return pendingCalls;},get reads(){return readCalls;},denyPending:()=>{pendingAllowed=false;},
    revokeAt:(n:number)=>{denyAt=n;},setUser:(v:AuthUser|null)=>{current=v;},denyBudget:()=>{allowed=false;},
    setNow:(v:number)=>{now=v;},patchQuote:(v:Partial<ConsultQuote>)=>{patch=v;},setResult:(v:ConsumeResult)=>{result=v;},fail:()=>{fail=true;}};
}
test('route registrar defaults off and requires explicit production PG configuration',()=>{
  const f=fixture(),r=new Router();
  registerConsultSpecialtyQuoteRoutes(r,f.d,{production:true,sandbox:false,pg:true});
  assert.equal(r.match('POST',CONSULT_QUOTE_PATH),null);
  registerConsultSpecialtyQuoteRoutes(r,f.d,{enabled:true,production:true,sandbox:false,pg:true});
  assert.ok(r.match('POST',CONSULT_QUOTE_PATH));assert.equal(r.match('POST',CONSULT_CONSENT_PATH),null);
  const s=new Router();registerConsultSpecialtyQuoteRoutes(s,f.d,{enabled:true,consentEnabled:true,production:true,sandbox:true,pg:true});
  assert.equal(s.match('POST',CONSULT_QUOTE_PATH),null);
});
test('quote returns exact price and expiry without owner identity or session material',async()=>{
  const f=fixture();
  assert.deepEqual(await issueConsultQuoteHttp(context(request),f.d),{kind:'quote',quoteId,vehicleId:vehicle,specialty:'electric',tariffRevision:'r1',total:95000,issuedAt:1000,expiresAt:2000});
  assert.deepEqual(f.scopes,[{clientId:owner,actorId:driver,vehicleId:vehicle}]);assert.deepEqual(f.lanes,['issue']);
});
test('client cannot supply owner, actor, session, price or arbitrary fields in quote request',async()=>{
  for(const extra of [{clientId:owner},{actorId:driver},{sessionHash:'x'},{total:1}]){
    const f=fixture();assert.deepEqual(await issueConsultQuoteHttp(context({...request,...extra}),f.d),{kind:'unavailable'});assert.equal(f.issued,0);
  }
  const f=fixture();assert.deepEqual(await issueConsultQuoteHttp(context({...request,vehicleId:null}),f.d),{kind:'unavailable'});
});
test('query token, mixed staff role, revoked auth and exhausted budget do not issue quote',async()=>{
  const f=fixture();assert.deepEqual(await issueConsultQuoteHttp(context(request,{query:new URLSearchParams('token=x')}),f.d),{kind:'unavailable'});
  const g=fixture();g.setUser({...user,roles:['driver','admin']});assert.deepEqual(await issueConsultQuoteHttp(context(request),g.d),{kind:'unavailable'});
  const h=fixture();h.denyBudget();assert.deepEqual(await issueConsultQuoteHttp(context(request),h.d),{kind:'unavailable'});assert.equal(h.issued,0);
});
test('changed employer, expired quote and revoked session suppress disclosure',async()=>{
  const f=fixture();f.setUser({...user,owner_id:vehicle});assert.deepEqual(await issueConsultQuoteHttp(context(request),f.d),{kind:'unavailable'});
  const g=fixture();g.setNow(2000);assert.deepEqual(await issueConsultQuoteHttp(context(request),g.d),{kind:'unavailable'});
  const h=fixture();h.revokeAt(2);assert.deepEqual(await issueConsultQuoteHttp(context(request),h.d),{kind:'unavailable'});
  const i=fixture();i.patchQuote({specialty:'air'});assert.deepEqual(await issueConsultQuoteHttp(context(request),i.d),{kind:'unavailable'});
});
test('explicit consent invokes one canonical operation with server-derived scope',async()=>{
  const f=fixture();
  assert.deepEqual(await consentConsultQuoteHttp(context(reserved),f.d),{kind:'recorded',orderId});
  assert.equal(f.consumed,1);assert.deepEqual(f.lanes,['consent']);
});
test('invalid consent and revoked authority before invocation are rejected',async()=>{
  for(const body of [consent,{...reserved,accepted:false},{...reserved,total:0},{...reserved,clientId:owner},{...reserved,termsRevision:''}]){
    const f=fixture();assert.deepEqual(await consentConsultQuoteHttp(context(body),f.d),{kind:'unavailable'});assert.equal(f.consumed,0);
  }
  const f=fixture();f.revokeAt(2);assert.deepEqual(await consentConsultQuoteHttp(context(reserved),f.d),{kind:'unavailable'});assert.equal(f.consumed,0);
});
test('already-used, requote and uncertain commit never authorize automatic replacement',async()=>{
  for(const status of ['already_used','requote'] as const){
    const f=fixture();f.setResult({status});assert.deepEqual(await consentConsultQuoteHttp(context(reserved),f.d),{kind:'unknown'});assert.equal(f.consumed,1);
  }
  const f=fixture();f.fail();assert.deepEqual(await consentConsultQuoteHttp(context(reserved),f.d),{kind:'unknown'});assert.equal(f.consumed,1);
});
test('post-commit revocation hides order ID without asserting noncommit',async()=>{
  const f=fixture();f.revokeAt(3);assert.deepEqual(await consentConsultQuoteHttp(context(reserved),f.d),{kind:'unknown'});assert.equal(f.consumed,1);
});

test('receipt is separately enabled and reads without consuming',async()=>{
  const f=fixture(),r=new Router();
  f.d.receipt=async(binding,c)=>{assert.equal(binding.scope.actorId,driver);assert.equal(c.quoteId,quoteId);return {kind:'recorded',orderId};};
  registerConsultSpecialtyQuoteRoutes(r,f.d,{enabled:true,receiptEnabled:true,production:true,sandbox:false,pg:true});
  assert.ok(r.match('POST',CONSULT_RECEIPT_PATH));assert.equal(r.match('POST',CONSULT_CONSENT_PATH),null);
  assert.deepEqual(await receiptConsultQuoteHttp(context(consent),f.d),{kind:'recorded',orderId});
  assert.deepEqual(f.lanes,['receipt']);assert.equal(f.consumed,0);
});
test('receipt revocation, absence and exhausted admission all leave outcome unknown',async()=>{
  const f=fixture();f.d.receipt=async()=>({kind:'recorded',orderId});f.revokeAt(2);
  assert.deepEqual(await receiptConsultQuoteHttp(context(consent),f.d),{kind:'unknown'});
  const g=fixture();g.d.receipt=async()=>({kind:'unknown'});
  assert.deepEqual(await receiptConsultQuoteHttp(context(consent),g.d),{kind:'unknown'});
  const h=fixture();h.d.receipt=async()=>{throw new Error('must not read');};h.denyBudget();
  assert.deepEqual(await receiptConsultQuoteHttp(context(consent),h.d),{kind:'unknown'});
  assert.equal(f.consumed+g.consumed+h.consumed,0);
});

test('pending endpoints require separate enable and complete providers before mounting consent',()=>{
  const f=fixture(),r=new Router();
  f.d.receipt=async()=>({kind:'unknown'});
  registerConsultSpecialtyQuoteRoutes(r,f.d,{enabled:true,consentEnabled:true,receiptEnabled:true,production:true,sandbox:false,pg:true});
  assert.equal(r.match('POST',CONSULT_PENDING_RESERVE_PATH),null);assert.equal(r.match('POST',CONSULT_CONSENT_PATH),null);
  const s=new Router();registerConsultSpecialtyQuoteRoutes(s,f.d,{enabled:true,pendingEnabled:true,consentEnabled:true,receiptEnabled:true,production:true,sandbox:false,pg:true});
  for(const path of [CONSULT_PENDING_RESERVE_PATH,CONSULT_PENDING_READ_PATH,CONSULT_CONSENT_PATH])assert.ok(s.match('POST',path));
  delete f.d.readPending;
  const v=new Router();registerConsultSpecialtyQuoteRoutes(v,f.d,{enabled:true,pendingEnabled:true,consentEnabled:true,receiptEnabled:true,production:true,sandbox:false,pg:true});
  assert.equal(v.match('POST',CONSULT_CONSENT_PATH),null);
});
test('reservation accepts exact revision and uses separate admission without consuming',async()=>{
  const f=fixture();assert.deepEqual(await reserveConsultPendingHttp(context(reserved),f.d),{kind:'reserved'});
  assert.deepEqual(f.lanes,['pending_reserve']);assert.equal(f.pending,1);assert.equal(f.consumed,0);
  const g=fixture();g.denyPending();assert.deepEqual(await reserveConsultPendingHttp(context(reserved),g.d),{kind:'unknown'});
  const h=fixture();h.revokeAt(3);assert.deepEqual(await reserveConsultPendingHttp(context(reserved),h.d),{kind:'unknown'});assert.equal(h.pending,1);
});
test('malformed reserve, missing provider and admission denial never invoke reservation',async()=>{
  for(const body of [consent,{...reserved,actorId:driver},{...reserved,termsRevision:' '}]){
    const f=fixture();assert.deepEqual(await reserveConsultPendingHttp(context(body),f.d),{kind:'unknown'});assert.equal(f.pending,0);
  }
  const f=fixture();f.denyBudget();assert.deepEqual(await reserveConsultPendingHttp(context(reserved),f.d),{kind:'unknown'});assert.equal(f.pending,0);
  const g=fixture();delete g.d.reservePending;assert.deepEqual(await consentConsultQuoteHttp(context(reserved),g.d),{kind:'unavailable'});assert.equal(g.consumed,0);
});
test('pending recovery derives principal without vehicle input and returns only exact proof',async()=>{
  const f=fixture();assert.deepEqual(await readConsultPendingHttp(context({}),f.d),{kind:'pending',proof:{scope:{actorId:driver,clientId:owner},body:consent}});
  assert.deepEqual(f.lanes,['pending_read']);assert.equal(f.reads,1);assert.equal(f.consumed,0);
  const g=fixture();assert.deepEqual(await readConsultPendingHttp(context({vehicleId:vehicle}),g.d),{kind:'unknown'});assert.equal(g.reads,0);
});
test('foreign proof, absent proof, final revocation and budget denial remain unknown',async()=>{
  const f=fixture();f.d.readPending=async()=>({scope:{actorId:owner,clientId:owner},body:consent});
  assert.deepEqual(await readConsultPendingHttp(context({}),f.d),{kind:'unknown'});
  const g=fixture();g.d.readPending=async()=>null;assert.deepEqual(await readConsultPendingHttp(context({}),g.d),{kind:'unknown'});
  const h=fixture();h.revokeAt(3);assert.deepEqual(await readConsultPendingHttp(context({}),h.d),{kind:'unknown'});assert.equal(h.reads,1);
  const i=fixture();i.denyBudget();assert.deepEqual(await readConsultPendingHttp(context({}),i.d),{kind:'unknown'});assert.equal(i.reads,0);
});
