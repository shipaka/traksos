import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerManualInterventionReportRoutes as register,MANUAL_INTERVENTION_REPORT_PATH as path,type ManualInterventionReportDeps} from '../src/http/manualInterventionReportRoutes.ts';
import {interventionReleaseDigest} from '../src/services/manualInterventionDisclosure.ts';
import type {SnapshotPage} from '../src/services/manualInterventionSnapshot.ts';

const scope={scopeId:'owner-scope',fromMs:100,toMs:200};
const sessionHash=createHash('sha256').update('synthetic-token').digest('hex');
const authority={actorId:'owner',sessionHash,authorityEpoch:'epoch1',scope};
const metadata={scope,releaseId:'release1',minimumCell:2,snapshotRevision:'r1',sources:['orders']};
const grant={...metadata,aggregateDigest:interventionReleaseDigest(metadata,5,2)};
const page:SnapshotPage={scope,revision:'r1',source:'orders',cursor:null,nextCursor:null,
  operationCoverage:'complete',eventCoverage:'complete',
  operations:Array.from({length:5},(_,i)=>({source:'orders',operationId:String(i),kind:'order',startedAtMs:100})),
  interventions:Array.from({length:2},(_,i)=>({source:'orders',operationId:String(i),eventId:String(i),occurredAtMs:150,reason:'manual_review',result:'resolved',measuredMinutes:5}))};
const capability={authority,reader:{open:async()=>({scope,revision:'r1',sources:['orders']}),page:async()=>page,stillAuthorized:async()=>true},
  policy:{authorize:async()=>grant,stillAuthorized:async()=>true}};
const deps=(overrides:Partial<ManualInterventionReportDeps>={}):ManualInterventionReportDeps=>({
  resolve:async()=>capability,consumeReadBudget:async()=>true,stillAuthorized:async()=>true,...overrides});
const ctx=(overrides:Partial<Ctx>={}):Ctx=>({
  req:{} as Ctx['req'],params:{},query:new URLSearchParams(),body:undefined,
  user:{id:'owner',phone:'',name:null,roles:['admin'],status:'active',owner_id:null},
  ip:'127.0.0.1',rawBody:'',headers:{authorization:'Bearer synthetic-token'},...overrides});
const hidden={status:'not_available'};
async function get(d:ManualInterventionReportDeps,c=ctx()){
  const router=new Router();register(router,d,true);
  return router.match('GET',path)!.route.handler(c);
}
test('disabled and missing dependency do not register a route',()=>{
  const router=new Router();register(router,deps());register(router,null,true);
  assert.equal(router.match('GET',path),null);
});
test('fixed GET returns minimal approved aggregate, using hashed bearer',async()=>{
  const d=deps({resolve:async(id)=>{assert.deepEqual(id,{actorId:'owner',sessionHash});return capability;}});
  assert.deepEqual(await get(d),{status:'available',operations:5,interventionRateBps:4000});
});
test('filters, body, missing bearer, malformed bearer and non-admin rejected before resolution',async()=>{
  let calls=0;const d=deps({resolve:async()=>{calls++;return capability;}});
  for(const c of [ctx({query:new URLSearchParams('scope=foreign')}),ctx({rawBody:'{}'}),ctx({headers:{}}),
    ctx({headers:{authorization:'Bearer a, Bearer b'}}),ctx({headers:{authorization:'Bearer a b'}}),
    ctx({user:{...ctx().user!,roles:['moderator']}}),ctx({user:null})])
    assert.deepEqual(await get(d,c),hidden);
  assert.equal(calls,0);
});
test('wrong actor/session and invalid authority scope are denied',async()=>{
  for(const a of [{...authority,actorId:'other'},{...authority,sessionHash:'wrong'},{...authority,authorityEpoch:''},{...authority,scope:{...scope,toMs:100}}])
    assert.deepEqual(await get(deps({resolve:async()=>({...capability,authority:a})})),hidden);
});
test('denied durable budget or initial authority does not open sources',async()=>{
  let opened=0;
  const cap={...capability,reader:{...capability.reader,open:async()=>{opened++;return null;}}};
  assert.deepEqual(await get(deps({resolve:async()=>cap,consumeReadBudget:async()=>false})),hidden);
  assert.deepEqual(await get(deps({resolve:async()=>cap,stillAuthorized:async()=>false})),hidden);
  assert.equal(opened,0);
});
test('late authority revocation and release digest mismatch suppress report',async()=>{
  let checks=0;
  assert.deepEqual(await get(deps({stillAuthorized:async()=>++checks===1})),hidden);
  assert.equal(checks,2);
  assert.deepEqual(await get(deps({resolve:async()=>({...capability,policy:{...capability.policy,
    authorize:async()=>({...grant,aggregateDigest:'0'.repeat(64)})}})})),hidden);
});
test('provider exceptions are not returned to callers',async()=>{
  assert.deepEqual(await get(deps({resolve:async()=>{throw new Error('private details');}})),hidden);
});
