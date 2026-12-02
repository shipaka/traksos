import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router,type AuthUser,type Ctx} from '../src/http/router.ts';
import {prepareConsultTermsHttp,registerConsultSpecialtyQuoteRoutes,CONSULT_TERMS_PATH,CONSULT_CONSENT_PATH,type ConsultQuoteHttpDeps} from '../src/http/consultSpecialtyQuoteRoutes.ts';
import {createConsultTermsReview,type ConsultTermsReview} from '../src/domain/consultSpecialtyTerms.ts';
import {composeConsultSpecialtyReviewOnly} from '../src/services/consultSpecialtyQuoteComposition.ts';
import type {Db} from '../src/db/index.ts';
const actor='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',id='00000000-0000-4000-8000-000000000004';
const token=Buffer.alloc(32,7).toString('base64url');
const user:AuthUser={id:actor,owner_id:owner,status:'active',roles:['driver'],phone:'',name:null};
const draft={description:'Synthetic',problem:null,paymentMethod:'invoice' as const};
const body={vehicleId:vehicle,quoteId:id,draft};
const review=createConsultTermsReview({id,scope:{actorId:actor,clientId:owner,vehicleId:vehicle},specialty:'electric',tariffRevision:'r1',total:95000,issuedAt:100,expiresAt:1000},
  draft,{id:vehicle,brand:'Truck',model:null,year:2020},{revision:'consult-offers:'+'a'.repeat(64),clientOfferId:actor,privacyOfferId:owner},'private-payment-policy')!;
function ctx(b:unknown=body,patch:Partial<Ctx>={}):Ctx{
  return {user,body:b,rawBody:JSON.stringify(b),query:new URLSearchParams(),req:{headers:{authorization:'Bearer '+token}},...patch} as Ctx;
}
function fixture(){
  let calls=0,auths=0,denyAt=Infinity,allowed=true,now=200,result:ConsultTermsReview|null=review;
  const lanes:string[]=[];
  const d:ConsultQuoteHttpDeps={auth:{async authenticate(){return ++auths>=denyAt?null:user;}},
    async reserve(b,lane){lanes.push(lane);assert.deepEqual(b.scope,review.terms.scope);assert.match(b.sessionHash,/^[a-f0-9]{64}$/);return allowed;},
    async issue(){throw Error('not issue');},async prepareTerms(b,q,d){calls++;assert.equal(q,id);assert.deepEqual(d,draft);return result;},now:()=>now};
  return {d,lanes,get calls(){return calls;},deny:()=>{allowed=false;},revoke:(n:number)=>{denyAt=n;},clock:(n:number)=>{now=n;},result:(v:ConsultTermsReview|null)=>{result=v;}};
}
test('review route is independently default off, never enables checkout',()=>{
  const f=fixture(),r=new Router();
  registerConsultSpecialtyQuoteRoutes(r,f.d,{enabled:true,production:true,sandbox:false,pg:true});
  assert.equal(r.match('POST',CONSULT_TERMS_PATH),null);
  const s=new Router();registerConsultSpecialtyQuoteRoutes(s,f.d,{enabled:true,termsEnabled:true,production:true,sandbox:false,pg:true,consentEnabled:true});
  assert.ok(s.match('POST',CONSULT_TERMS_PATH));assert.equal(s.match('POST',CONSULT_CONSENT_PATH),null);
});
test('returns only exact client-visible fields, shares issue budget',async()=>{
  const f=fixture(),v=await prepareConsultTermsHttp(ctx(),f.d);
  assert.deepEqual(v,{kind:'terms',termsRevision:review.revision,quoteId:id,vehicleId:vehicle,specialty:'electric',tariffRevision:'r1',total:95000,
    issuedAt:100,expiresAt:1000,description:draft.description,problem:null,paymentMethod:'invoice',vehicle:review.terms.vehicle,
    clientOfferId:actor,privacyOfferId:owner});
  assert.deepEqual(f.lanes,['issue']);assert.equal(f.calls,1);
});
test('forged fields, missing vehicle, query or oversized raw body cannot prepare',async()=>{
  const f=fixture();
  for(const x of [ctx({...body,total:1}),ctx({...body,vehicleId:null}),ctx({...body,draft:{...draft,paymentMethod:'cash'}}),
    ctx({...body,draft:{...draft,offerId:owner}}),ctx(body,{query:new URLSearchParams('token=x')}),ctx(body,{rawBody:'x'.repeat(2049)})])
    assert.deepEqual(await prepareConsultTermsHttp(x,f.d),{kind:'unavailable'});
  assert.equal(f.calls,0);
});
test('admission, session before and after preparation, expiration and invalid digest fail closed',async()=>{
  for(const mode of ['budget','before','after','expiry','digest','missing'] as const){
    const f=fixture();
    if(mode==='budget')f.deny();if(mode==='before')f.revoke(2);if(mode==='after')f.revoke(3);
    if(mode==='expiry')f.clock(1000);if(mode==='digest')f.result({...review,revision:'bad'});if(mode==='missing')f.result(null);
    assert.deepEqual(await prepareConsultTermsHttp(ctx(),f.d),{kind:'unavailable'},mode);
    if(mode==='budget'||mode==='before')assert.equal(f.calls,0);
  }
});
test('concrete review composition requires explicit terms/payment gates and supplies no purchase capabilities',()=>{
  const rule={windowSeconds:60,session:1,actor:2,global:3};
  const c={enabled:true,termsEnabled:true,production:true,sandbox:false,ttlMs:10000,auditPrivilegesReady:true,admissionSchemaReady:true,
    offerAuthorityReady:true,termsSchemaReady:true,paymentAuthorityReady:true,tariff:{enabled:true,specialties:['electric'],approvers:[actor]},
    admission:{issue:rule,pending_reserve:rule,pending_read:rule,consent:rule,receipt:rule}};
  const db={driver:'pg'} as Db,auth={async authenticate(){return null;}},payment=async()=>null;
  assert.equal(composeConsultSpecialtyReviewOnly(db,auth,{...c,paymentAuthorityReady:false},payment),null);
  assert.equal(composeConsultSpecialtyReviewOnly(db,auth,{...c,termsSchemaReady:false},payment),null);
  const d=composeConsultSpecialtyReviewOnly(db,auth,c,payment);assert.ok(d?.prepareTerms);
  assert.equal(d.consume,undefined);assert.equal(d.reservePending,undefined);assert.equal(d.receipt,undefined);
});
