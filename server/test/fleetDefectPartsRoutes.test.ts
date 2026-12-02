import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {Router,HttpError,type AuthedCtx,type AuthUser} from '../src/http/router.ts';
import {registerFleetDefectPartsRoutes,type DefectPartsHttpProvider} from '../src/http/fleetDefectPartsRoutes.ts';

const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  const actor:AuthUser={id:randomUUID(),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const orgId=randomUUID(),vehicleId=randomUUID(),sheetId=randomUUID(),revision=2;
  const root='/api/fleet/organizations/'+orgId+'/vehicles/'+vehicleId+'/defect-sheets/'+sheetId+'/parts';
  const selection={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',quantity:2};
  const input={expectedRevision:revision,selections:[selection]};
  const write={expectedRevision:revision,requestId:randomUUID(),previousId:null,intentId:randomUUID(),selection};
  const p={actorId:actor.id,organizationId:orgId,vehicleId,fence:'epoch1',canRequestReview:true,
    projection:{sheetId,revision,lines:[{...selection,component:'Тормоза',state:'confirmed_for_planning'}]},
    demand:{sheetId,revision,state:'linked',groups:[{skuId:randomUUID(),demandRef:randomUUID(),
      required:2,sourceLineIds:['l1'],status:'shortfall',remaining:2,suggestedStock:0,additionalShortfall:2}],
      unlinkedLineIds:[] as string[],reservationCreated:false,purchaseCreated:false}};
  const receipt={actorId:actor.id,organizationId:orgId,vehicleId,sheetId,revision,requestId:write.requestId,
    eventId:randomUUID(),replayed:false,fence:'epoch1'};
  const history={actorId:actor.id,organizationId:orgId,vehicleId,sheetId,revision,fence:'epoch1',
    items:[{sheetId,revision,requestId:write.requestId,eventId:receipt.eventId,recordedAt:'2026-12-01T10:00:00.000Z'}],
    nextBeforeEventId:null as string|null,observation:'observed'};
  const state={reads:0,writes:0,receipts:0,auths:0,checks:0,revoke:false,allowed:true};
  const bearer='a'.repeat(43);
  const auth={async authenticate(t:string|null|undefined){
    assert.equal(t,bearer);state.auths++;
    return state.revoke&&state.auths>1?null:actor;
  }};
  const provider:DefectPartsHttpProvider={
    async read(a,t,s,b){assert.equal(a.id,actor.id);assert.equal(t,bearer);
      assert.deepEqual(s,{organizationId:orgId,vehicleId,sheetId,revision});assert.deepEqual(b,input);
      state.reads++;return p;},
    async append(a,t,s,b){assert.equal(a.id,actor.id);assert.equal(t,bearer);
      assert.equal(s.sheetId,sheetId);assert.deepEqual(b,write);state.writes++;return receipt;},
    async receipts(a,t,s,b){assert.equal(a.id,actor.id);assert.equal(t,bearer);
      assert.equal(s.sheetId,sheetId);assert.equal(b.expectedRevision,revision);state.receipts++;return history;},
    async canDisclose(a,t,s,fence){assert.equal(a.id,actor.id);assert.equal(t,bearer);
      assert.equal(s.organizationId,orgId);assert.equal(fence,'epoch1');state.checks++;return state.allowed;},
  };
  const router=new Router();
  registerFleetDefectPartsRoutes(router,{enabled:true,auth,provider});
  async function call(path:string,body:unknown,patch:Partial<AuthedCtx>={}){
    const matched=router.match('POST',root+path)!;
    assert.equal(matched.route.auth,true);
    const c={params:matched.params,user:actor,query:new URLSearchParams(),headers:{authorization:'Bearer '+bearer},
      rawBody:JSON.stringify(body),body,...patch} as AuthedCtx;
    return matched.route.handler(c);
  }
  return {actor,root,auth,provider,state,p,receipt,history,input,write,call};
}
test('F default-off and no provider means no registered routes',()=>{
  const f=fixture(),r=new Router();
  registerFleetDefectPartsRoutes(r,{auth:f.auth,provider:f.provider});
  assert.equal(r.match('POST',f.root+'/preview'),null);
  registerFleetDefectPartsRoutes(r,{enabled:true,auth:f.auth});
  assert.equal(r.match('POST',f.root+'/evidence'),null);
});
test('F preview returns exact A/D snapshot without internal fence or actor',async()=>{
  const f=fixture(),v=await f.call('/preview',f.input);
  assert.deepEqual(v.projection,f.p.projection);assert.deepEqual(v.demand,f.p.demand);
  assert.equal('fence' in v,false);assert.equal('actorId' in v,false);
  assert.equal(f.state.auths,3);assert.equal(f.state.checks,1);
});
test('F header-only session, actor mismatch and query tokens are denied',async()=>{
  const f=fixture();
  await assert.rejects(f.call('/preview',f.input,{headers:{}}),status(401));
  await assert.rejects(f.call('/preview',f.input,{query:new URLSearchParams('token=x')}),status(401));
  await assert.rejects(f.call('/preview',f.input,{user:{...f.actor,id:randomUUID()}}),status(401));
  assert.equal(f.state.reads,0);
});
test('F oversized, duplicate or forged browser evidence never reaches provider',async()=>{
  const f=fixture();
  await assert.rejects(f.call('/preview',f.input,{rawBody:'x'.repeat(131073)}),status(413));
  await assert.rejects(f.call('/preview',{...f.input,selections:[...f.input.selections,...f.input.selections]}),status(400));
  await assert.rejects(f.call('/evidence',{...f.write,review:{compatibility:'compatible'}}),status(400));
  assert.equal(f.state.reads,0);assert.equal(f.state.writes,0);
});
test('F wrong scope, missing coverage or unconfirmed grouped part are denied',async()=>{
  const f=fixture();f.p.organizationId=randomUUID();await assert.rejects(f.call('/preview',f.input),status(403));
  const g=fixture();g.p.demand.groups[0].required=3;await assert.rejects(g.call('/preview',g.input),status(409));
  const h=fixture();h.p.projection.lines[0].state='needs_mechanic_confirmation';
  await assert.rejects(h.call('/preview',h.input),status(409));
});
test('F reauthentication and disclosure fence deny stale preview',async()=>{
  const f=fixture();f.state.revoke=true;await assert.rejects(f.call('/preview',f.input),status(401));
  const g=fixture();g.state.allowed=false;await assert.rejects(g.call('/preview',g.input),status(403));
});
test('F append exposes exact receipt only; revoked postcommit disclosure is not success',async()=>{
  const f=fixture(),v=await f.call('/evidence',f.write);
  assert.deepEqual(v,{sheetId:f.receipt.sheetId,revision:2,requestId:f.write.requestId,eventId:f.receipt.eventId,replayed:false});
  assert.equal(f.state.writes,1);
  const g=fixture();g.state.allowed=false;await assert.rejects(g.call('/evidence',g.write),status(403));
  assert.equal(g.state.writes,1);
  const h=fixture();h.receipt.requestId=randomUUID();
  await assert.rejects(h.call('/evidence',h.write),/evidence_receipt_scope_mismatch/);
});

test('H receipt route is opt-in and returns only own historical observation',async()=>{
  const f=fixture(),v=await f.call('/receipts',{expectedRevision:2,requestId:f.write.requestId});
  assert.deepEqual(v,{sheetId:f.receipt.sheetId,revision:2,items:f.history.items,
    nextBeforeEventId:null,observation:'observed'});
  assert.equal(f.state.writes,0);assert.equal(f.state.receipts,1);
  const r=new Router(),{receipts:_unused,...without}=f.provider;
  registerFleetDefectPartsRoutes(r,{enabled:true,auth:f.auth,provider:without});
  assert.equal(r.match('POST',f.root+'/receipts'),null);
});
test('H empty receipt search is not observed; rejects invented result and revoked access',async()=>{
  const f=fixture();f.history.items=[];f.history.observation='not_observed';
  assert.equal((await f.call('/receipts',{expectedRevision:2,beforeEventId:null})).observation,'not_observed');
  const g=fixture();g.history.items[0].requestId=randomUUID();
  await assert.rejects(g.call('/receipts',{expectedRevision:2,requestId:g.write.requestId}),/invalid_receipt_page/);
  const h=fixture();h.state.allowed=false;
  await assert.rejects(h.call('/receipts',{expectedRevision:2,beforeEventId:null}),status(403));
});
