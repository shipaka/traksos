import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Router,type AuthUser,type Ctx} from '../src/http/router.ts';
import {NEXT_WORK_CONSENT_PATH,readInviteConsent,changeInviteConsent,registerNextWorkInviteConsentRoutes,type InviteConsentHttpDeps} from '../src/http/nextWorkInviteConsentRoutes.ts';
import type {InviteConsentReadResult,InviteConsentResult} from '../src/services/nextWorkInviteConsent.ts';
const id='00000000-0000-4000-8000-000000000001',token=Buffer.alloc(32,7).toString('base64url');
const user:AuthUser={id,phone:'synthetic',name:null,roles:['master'],status:'active',owner_id:null};
const actor={performerId:id,sessionHash:createHash('sha256').update(token).digest('hex')};
const intent={enabled:true,expectedRevision:0,termsVersion:'v1'};
const current={kind:'current' as const,enabled:false,effective:false,revision:0,termsVersion:'v1',acceptedTermsVersion:null,canEnable:true};
function ctx(body?:unknown):Ctx{
  const headers={authorization:'Bearer '+token};
  return {req:{headers} as Ctx['req'],params:{},query:new URLSearchParams(),body,user,ip:'127.0.0.1',
    rawBody:body===undefined?'':JSON.stringify(body),headers};
}
function harness(opts:{auth?:(AuthUser|null)[];budget?:boolean;read?:InviteConsentReadResult;write?:InviteConsentResult;fail?:boolean}={}){
  const events:unknown[][]=[],auth=[...(opts.auth??[user,user])];
  const d:InviteConsentHttpDeps={
    auth:{async authenticate(t){assert.equal(t,token);events.push(['auth']);return auth.shift()??null;}},
    budget:{async reserve(a,lane){events.push(['budget',a,lane]);return opts.budget??true;}},
    reader:{async read(a){events.push(['read',a]);return opts.read??current;}},
    writer:{async change(a,i){events.push(['write',a,i]);if(opts.fail)throw Error('private');
      return opts.write??{kind:'saved',enabled:i.enabled,revision:i.expectedRevision+1,termsVersion:i.termsVersion};}}
  };return {d,events};
}
test('routes absent unless production schema and consent management explicitly ready',()=>{
  const {d}=harness();
  for(const config of [{enabled:true,production:true,sandbox:false},{schemaReady:true,production:true,sandbox:false},
    {schemaReady:true,enabled:true,production:true,sandbox:true}]){
    const r=new Router();registerNextWorkInviteConsentRoutes(r,d,config);assert.equal(r.match('GET',NEXT_WORK_CONSENT_PATH),null);
  }
  const r=new Router();registerNextWorkInviteConsentRoutes(r,d,{schemaReady:true,enabled:true,production:true,sandbox:false});
  assert.deepEqual(r.match('GET',NEXT_WORK_CONSENT_PATH)?.route.auth,['master']);
  assert.deepEqual(r.match('POST',NEXT_WORK_CONSENT_PATH)?.route.auth,['master']);
});
test('readback reports current state only and drops extra source fields',async()=>{
  const payload={...current,secret:'never forward'};
  const h=harness({read:payload});assert.deepEqual(await readInviteConsent(ctx(),h.d),current);
  assert.deepEqual(h.events,[['auth'],['budget',actor,'read'],['read',actor],['auth']]);
});
test('malformed or inconsistent read projection is unknown',async()=>{
  for(const read of [{...current,effective:true},{...current,revision:1},{...current,enabled:true}]){
    const h=harness({read});assert.deepEqual(await readInviteConsent(ctx(),h.d),{kind:'unknown'});
  }
});
test('enable and withdrawal use distinct admission lanes and exact server actor',async()=>{
  for(const enabled of [true,false]){
    const h=harness(),i={...intent,enabled};
    assert.deepEqual(await changeInviteConsent(ctx(i),h.d),{kind:'saved',enabled,revision:1,termsVersion:'v1'});
    assert.deepEqual(h.events,[['auth'],['budget',actor,enabled?'enable':'withdraw'],['write',actor,i],['auth']]);
  }
});
test('extra identity, malformed revision, query token or wrong role never reach sources',async()=>{
  const c=ctx(intent);
  for(const bad of [ctx({...intent,performerId:id}),ctx({...intent,expectedRevision:-1}),ctx({...intent,enabled:'true'}),
    {...c,query:new URLSearchParams('token='+token)},{...c,user:{...user,roles:['client']}},
    {...c,req:{headers:{}} as Ctx['req']}]) {
    const h=harness();assert.deepEqual(await changeInviteConsent(bad,h.d),{kind:'unknown'});assert.deepEqual(h.events,[]);
  }
});
test('admission denial prevents write and final revocation hides receipt',async()=>{
  const h=harness({budget:false});assert.deepEqual(await changeInviteConsent(ctx(intent),h.d),{kind:'unknown'});
  assert.equal(h.events.some(x=>x[0]==='write'),false);
  const revoked=harness({auth:[user,null]});assert.deepEqual(await changeInviteConsent(ctx(intent),revoked.d),{kind:'unknown'});
  assert.equal(revoked.events.some(x=>x[0]==='write'),true);
});
test('conflict distinct from uncertain or malformed write receipt; no retry',async()=>{
  const conflict=harness({write:{kind:'conflict'}});assert.deepEqual(await changeInviteConsent(ctx(intent),conflict.d),{kind:'conflict'});
  for(const opts of [{fail:true},{write:{kind:'unknown' as const}},{write:{kind:'saved' as const,enabled:false,revision:1,termsVersion:'v1'}}]){
    const h=harness(opts);assert.deepEqual(await changeInviteConsent(ctx(intent),h.d),{kind:'unknown'});
    assert.equal(h.events.filter(x=>x[0]==='write').length,1);
  }
});

test('staff and fleet-member master role cannot use self-service consent route',async()=>{
  for(const actor of [{...user,roles:['master','admin']},{...user,roles:['master','moderator']},
    {...user,owner_id:'00000000-0000-4000-8000-000000000002'}]){
    const h=harness();
    assert.deepEqual(await changeInviteConsent({...ctx(intent),user:actor},h.d),{kind:'unknown'});
    assert.deepEqual(await readInviteConsent({...ctx(),user:actor},h.d),{kind:'unknown'});
    assert.deepEqual(h.events,[]);
  }
});
