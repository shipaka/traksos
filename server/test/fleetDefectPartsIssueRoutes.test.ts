import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {Router,HttpError,type AuthUser,type AuthedCtx} from '../src/http/router.ts';
import {registerFleetDefectPartsRoutes,type DefectPartsHttpProvider} from '../src/http/fleetDefectPartsRoutes.ts';
import {FleetDefectPartsClient} from '../../web/src/screens/fleetDefectPartsClient.ts';
import type {PartsGrant} from '../../web/src/screens/fleetDefectPartsView.ts';

const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  const actor:AuthUser={id:randomUUID(),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const organizationId=randomUUID(),vehicleId=randomUUID(),sheetId=randomUUID(),intentId=randomUUID();
  const scope={organizationId,vehicleId,sheetId,revision:2};
  const root='/api/fleet/organizations/'+organizationId+'/vehicles/'+vehicleId+'/defect-sheets/'+sheetId+'/parts';
  const selection={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',quantity:1};
  const input={expectedRevision:2,requestId:randomUUID(),previousId:null,selection,action:'review' as const};
  const state={issued:0,checked:0,auths:0,denied:false,revoked:false,wrong:false,drop:false};
  const bearer='a'.repeat(43),calls:unknown[]=[];
  const auth={async authenticate(t:string|null|undefined){assert.equal(t,bearer);state.auths++;
    return state.revoked&&state.auths>1?null:actor;}};
  const provider:DefectPartsHttpProvider={
    async read(){throw Error('unexpected preview');},async append(){throw Error('unexpected append');},
    async canDisclose(){throw Error('must use intent fence');},
    async issue(a,t,s,b){assert.equal(a.id,actor.id);assert.equal(t,bearer);assert.deepEqual(s,scope);
      state.issued++;calls.push(structuredClone(b));
      return {actorId:actor.id,...scope,intentId,requestId:state.wrong?randomUUID():b.requestId,fence:'epoch1'};},
    async canDiscloseIssue(a,t,s,b,i,f){assert.equal(a.id,actor.id);assert.equal(t,bearer);assert.deepEqual(s,scope);
      assert.deepEqual(b,calls.at(-1));assert.equal(i,intentId);assert.equal(f,'epoch1');state.checked++;return !state.denied;},
  };
  const router=new Router();registerFleetDefectPartsRoutes(router,{enabled:true,auth,provider});
  async function call(body:unknown,patch:Partial<AuthedCtx>={}){
    const match=router.match('POST',root+'/intent')!;assert.equal(match.route.auth,true);
    return match.route.handler({params:match.params,user:actor,query:new URLSearchParams(),headers:{authorization:'Bearer '+bearer},
      rawBody:JSON.stringify(body),body,...patch} as AuthedCtx);
  }
  const grant:PartsGrant={accountId:actor.id,...scope,sessionEpoch:'session',generation:1,canRead:true,canRequestReview:true};
  const client=new FleetDefectPartsClient({online:()=>true,isCurrent:()=>true,now:()=>100,newId:randomUUID,
    async post(path,body){assert.equal(path,root+'/intent');const result=await call(body);
      if(state.drop)throw Error('lost response');return result;}});
  return {actor,root,input,scope,intentId,state,auth,provider,call,calls,grant,client,selection};
}
test('S route absent by default or without both issuer and distinct fence',()=>{
  const f=fixture(),r=new Router();
  registerFleetDefectPartsRoutes(r,{auth:f.auth,provider:f.provider});
  assert.equal(r.match('POST',f.root+'/intent'),null);
  const {canDiscloseIssue:_fence,...without}=f.provider;
  registerFleetDefectPartsRoutes(r,{enabled:true,auth:f.auth,provider:without});
  assert.equal(r.match('POST',f.root+'/intent'),null);
});
test('S exact scope and fresh authorization return only intent and request IDs',async()=>{
  const f=fixture();assert.deepEqual(await f.call(f.input),{intentId:f.intentId,requestId:f.input.requestId});
  assert.equal(f.state.issued,1);assert.equal(f.state.checked,1);assert.equal(f.state.auths,3);
});
test('S rejects client approval payload and query credentials before issuance',async()=>{
  const f=fixture();await assert.rejects(f.call({...f.input,approval:true}),status(400));
  await assert.rejects(f.call(f.input,{query:new URLSearchParams('token=x')}),status(401));
  assert.equal(f.state.issued,0);
});
test('S no disclosure on wrong request, revoked session or denied intent fence',async()=>{
  const f=fixture();f.state.wrong=true;await assert.rejects(f.call(f.input),status(403));assert.equal(f.state.checked,0);
  const g=fixture();g.state.revoked=true;await assert.rejects(g.call(g.input),status(401));assert.equal(g.state.checked,0);
  const h=fixture();h.state.denied=true;await assert.rejects(h.call(h.input),status(403));assert.equal(h.state.issued,1);
});
test('S explicit client retry preserves exact prepared body through lost issuance response',async()=>{
  const f=fixture(),prepared=f.client.prepareIntent(f.grant,f.selection,null,'review',true);
  f.state.drop=true;await assert.rejects(f.client.issuePrepared(f.grant,prepared),/lost response/);
  f.state.drop=false;const result=await f.client.issuePrepared(f.grant,prepared);
  assert.equal(result.requestId,prepared.body.requestId);assert.equal(result.intentId,f.intentId);
  assert.deepEqual(f.calls[0],f.calls[1]);assert.equal(f.calls.length,2);
});
test('S invalidation during issuance rejects late result without automatic retry',async()=>{
  const f=fixture(),prepared=f.client.prepareIntent(f.grant,f.selection,null,'review',true);
  const p=f.client.issuePrepared(f.grant,prepared);f.client.invalidate();
  await assert.rejects(p,/obsolete_intent/);assert.equal(f.state.issued,1);
});
