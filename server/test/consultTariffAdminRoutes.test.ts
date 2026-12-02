import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router,type AuthUser,type Ctx} from '../src/http/router.ts';
import {registerConsultTariffAdminRoutes,reviewConsultTariffHttp,decideConsultTariffHttp,confirmConsultTariffHttp,TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_DECISION_PATH,TARIFF_ADMIN_CONFIRM_PATH,type TariffAdminHttpDeps} from '../src/http/consultTariffAdminRoutes.ts';
const actor='00000000-0000-4000-8000-000000000001',token=Buffer.alloc(32,7).toString('base64url'),confirmation=Buffer.alloc(32,8).toString('base64url');
const user:AuthUser={id:actor,phone:'+70000000000',name:null,roles:['admin'],status:'active',owner_id:null};
const review={settingsAuditId:'101',pricingDigest:'a'.repeat(64),lastDecisionId:null};
const body={review,decision:'approve',confirmed:true,confirmation};
const password='synthetic-current-password',passwordBody={review,decision:'approve',confirmed:true,password};
const snapshot={kind:'review' as const,review,status:'unapproved' as const,prices:[{specialty:'electric',total:95000}],canApprove:true,canRevoke:false};
function ctx(body:unknown,u:AuthUser|null=user):Ctx{return {body,user:u,req:{headers:{authorization:'Bearer '+token}},query:new URLSearchParams(),rawBody:JSON.stringify(body)} as Ctx;}
function fixture(){
  let authCalls=0,denyAt=Infinity,allowed=true,confirmed=true,used=false,writes=0,reads=0,grants=0,fail=false,secure=true,issues=0,issueAllowed=true,stale=false;
  const lanes:string[]=[];
  const d:TariffAdminHttpDeps={
    auth:{async authenticate(t){assert.equal(t,token);return ++authCalls>=denyAt?null:user;}},
    async reserve(b,l){assert.equal(b.actorId,actor);assert.match(b.sessionHash,/^[a-f0-9]{64}$/);lanes.push(l);return allowed;},
    secureRequest:()=>secure,
    confirmation:{async issue(b,r,decision,p){issues++;assert.equal(b.actorId,actor);assert.deepEqual(r,review);assert.equal(decision,'approve');assert.equal(p,password);return issueAllowed?confirmation:null;}},
    service:{async read(){reads++;return stale?{...snapshot,review:{...review,settingsAuditId:'103'}}:snapshot;},async decide(b,r,decision,c){grants++;assert.equal(b.actorId,actor);assert.deepEqual(r,review);assert.equal(c,confirmation);if(used||!confirmed)return {kind:'unavailable'};used=true;writes++;if(fail)throw new Error('private db detail');return {kind:'recorded',decision,revision:'consult-audit:102'};}}
  };
  return {d,lanes,get authCalls(){return authCalls;},get writes(){return writes;},get reads(){return reads;},get grants(){return grants;},get issues(){return issues;},insecure:()=>{secure=false;},stale:()=>{stale=true;},wrongPassword:()=>{issueAllowed=false;},deny:()=>{allowed=false;},noGrant:()=>{confirmed=false;},revoke:(n:number)=>{denyAt=n;},fail:()=>{fail=true;}};
}
test('admin routes default off; decision separately enabled with confirmation provider',()=>{
  const f=fixture(),r=new Router();
  registerConsultTariffAdminRoutes(r,f.d,{production:true,sandbox:false,pg:true});assert.equal(r.match('POST',TARIFF_ADMIN_REVIEW_PATH),null);
  registerConsultTariffAdminRoutes(r,f.d,{enabled:true,production:true,sandbox:false,pg:true});
  assert.ok(r.match('POST',TARIFF_ADMIN_REVIEW_PATH));assert.equal(r.match('POST',TARIFF_ADMIN_DECISION_PATH),null);
  const x=new Router();registerConsultTariffAdminRoutes(x,f.d,{enabled:true,decisionEnabled:true,production:true,sandbox:false,pg:true});assert.ok(x.match('POST',TARIFF_ADMIN_DECISION_PATH));
});
test('read uses empty body, admin identity and separate admission',async()=>{
  const f=fixture();assert.deepEqual(await reviewConsultTariffHttp(ctx({}),f.d),snapshot);assert.deepEqual(f.lanes,['review']);
  assert.deepEqual(await reviewConsultTariffHttp(ctx({actorId:actor}),f.d),{kind:'unavailable'});
  assert.deepEqual(await reviewConsultTariffHttp(ctx({}, {...user,roles:['admin','client']}),f.d),{kind:'unavailable'});assert.equal(f.reads,1);
});
test('decision requires explicit exact review, grant, and confirmation',async()=>{
  for(const b of [{...body,actorId:actor},{...body,confirmed:false},{...body,confirmation:token},{...body,review:{...review,settingsAuditId:'0'}}]){
    const f=fixture();assert.deepEqual(await decideConsultTariffHttp(ctx(b),f.d),{kind:'unavailable'});assert.equal(f.writes,0);assert.equal(f.grants,0);
  }
  const f=fixture();assert.deepEqual(await decideConsultTariffHttp(ctx(body),f.d),{kind:'recorded',decision:'approve',revision:'consult-audit:102'});
  assert.deepEqual(await decideConsultTariffHttp(ctx(body),f.d),{kind:'unknown'});assert.equal(f.writes,1);
});
test('budget denial, absent confirmation or revocation before write block the decision',async()=>{
  const f=fixture();f.deny();assert.deepEqual(await decideConsultTariffHttp(ctx(body),f.d),{kind:'unavailable'});assert.equal(f.grants,0);
  const g=fixture();g.noGrant();assert.deepEqual(await decideConsultTariffHttp(ctx(body),g.d),{kind:'unknown'});assert.equal(g.writes,0);
  const h=fixture();h.revoke(2);assert.deepEqual(await decideConsultTariffHttp(ctx(body),h.d),{kind:'unavailable'});assert.equal(h.writes,0);
});
test('ambiguous commit or final revocation never exposes decision as confirmed',async()=>{
  const f=fixture();f.fail();assert.deepEqual(await decideConsultTariffHttp(ctx(body),f.d),{kind:'unknown'});assert.equal(f.writes,1);
  const g=fixture();g.revoke(3);assert.deepEqual(await decideConsultTariffHttp(ctx(body),g.d),{kind:'unknown'});assert.equal(g.writes,1);
});

test('confirmation route is default off and requires trusted ingress and issuer',()=>{
  const f=fixture(),r=new Router();
  registerConsultTariffAdminRoutes(r,{...f.d,secureRequest:undefined},{enabled:true,decisionEnabled:true,production:true,sandbox:false,pg:true});
  assert.equal(r.match('POST',TARIFF_ADMIN_REVIEW_PATH),null);assert.equal(r.match('POST',TARIFF_ADMIN_CONFIRM_PATH),null);assert.equal(r.match('POST',TARIFF_ADMIN_DECISION_PATH),null);
  const x=new Router();registerConsultTariffAdminRoutes(x,f.d,{enabled:true,decisionEnabled:true,production:true,sandbox:false,pg:true});
  assert.ok(x.match('POST',TARIFF_ADMIN_CONFIRM_PATH));
});
test('password confirmation is purpose bound, uses separate admission and never writes a decision',async()=>{
  const f=fixture();
  assert.deepEqual(await confirmConsultTariffHttp(ctx(passwordBody),f.d),{kind:'confirmation',confirmation});
  assert.deepEqual(f.lanes,['confirmation']);assert.equal(f.issues,1);assert.equal(f.writes,0);
});
test('insecure request, stale review, bad shape or denied admission cannot invoke password verifier',async()=>{
  for(const body of [{...passwordBody,actorId:actor},{...passwordBody,password:''},{...passwordBody,confirmed:false}]){
    const f=fixture();assert.deepEqual(await confirmConsultTariffHttp(ctx(body),f.d),{kind:'unavailable'});assert.equal(f.issues,0);
  }
  for(const action of ['insecure','stale','deny'] as const){
    const f=fixture();f[action]();assert.deepEqual(await confirmConsultTariffHttp(ctx(passwordBody),f.d),{kind:'unavailable'});assert.equal(f.issues,0);
  }
  const f=fixture();f.insecure();assert.deepEqual(await decideConsultTariffHttp(ctx(body),f.d),{kind:'unavailable'});assert.equal(f.writes,0);
});
test('invalid password and revoked admin after issue reveal no grant',async()=>{
  const f=fixture();f.wrongPassword();assert.deepEqual(await confirmConsultTariffHttp(ctx(passwordBody),f.d),{kind:'unavailable'});
  const g=fixture();g.revoke(3);assert.deepEqual(await confirmConsultTariffHttp(ctx(passwordBody),g.d),{kind:'unavailable'});assert.equal(g.issues,1);
});

test('insecure, missing or throwing ingress cannot authenticate, reserve or read review',async()=>{
  const f=fixture();f.insecure();
  for(const deps of [f.d,{...f.d,secureRequest:undefined},{...f.d,secureRequest:()=>{throw Error('private ingress detail');}}]){
    assert.deepEqual(await reviewConsultTariffHttp(ctx({}),deps),{kind:'unavailable'});
  }
  assert.equal(f.authCalls,0);assert.equal(f.reads,0);assert.deepEqual(f.lanes,[]);
});
