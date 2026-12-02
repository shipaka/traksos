import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Router,type AuthUser,type Ctx} from '../src/http/router.ts';
import {registerOrderLocationRoutes,readOrderLocation,prepareOrderLocation,issueOrderLocation,decideOrderLocation,
  type OrderLocationHttpDeps,ORDER_LOCATION_PATH} from '../src/http/orderLocationRoutes.ts';
import {proposeLocationChange,type LocationOrderSnapshot,type LocationTariffEvidence} from '../src/domain/orderLocationConsent.ts';
const id='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',
  performer='00000000-0000-4000-8000-000000000003',proposalId='00000000-0000-4000-8000-000000000004',
  quoteId='00000000-0000-4000-8000-000000000005';
const token=Buffer.alloc(32,23).toString('base64url'),sessionHash=createHash('sha256').update(token).digest('hex');
const user=(actorId=owner,roles=['client']):AuthUser=>({id:actorId,roles,status:'active',owner_id:null,phone:'hidden',name:null});
const old={lat:59.91,lng:30.3,regionId:'spb',zoneId:'spb'},next={lat:59.95,lng:30.35,regionId:'spb',zoneId:'spb'};
const order:LocationOrderSnapshot={orderId:id,ownerId:owner,performerId:performer,revision:'r:1',status:'accepted',
  service:'electric',location:old,agreedCallOut:100000,standaloneRoadCall:true,reconsentEligible:true};
const quote:LocationTariffEvidence={orderId:id,orderRevision:'r:1',quoteId,tariffRevision:'t:1',location:next,
  callOut:100000,currency:'RUB',issuedAtMs:100,expiresAtMs:1000,verified:true};
const p=proposeLocationChange(order,quote,proposalId,200)!;
const command={requestId:'request-01',location:next};
const decision={requestId:'request-02',proposalId,proposalDigest:p.digest,action:'approve'};
function ctx(body?:unknown,u:AuthUser|null=user(),opts:{authorization?:string;query?:string;type?:string;raw?:string}={}):Ctx{
  const headers={authorization:opts.authorization??'Bearer '+token,'content-type':opts.type??'application/json'};
  return {req:{headers},headers,params:{id},query:new URLSearchParams(opts.query??''),body,user:u,
    ip:'127.0.0.1',rawBody:opts.raw??(body===undefined?'':JSON.stringify(body))} as unknown as Ctx;
}
function fixture(opts:{actor?:AuthUser;deny?:boolean;revokedAfter?:boolean;budget?:boolean;blocked?:boolean;throws?:boolean}={}){
  const calls:string[]=[];let auth=0;
  const actor=opts.actor??user(),role=actor.id===owner?'owner':'performer';
  const check=(s:unknown)=>assert.deepEqual(s,{orderId:id,actorId:actor.id,sessionHash});
  const d:OrderLocationHttpDeps={
    auth:{async authenticate(t){assert.equal(t,token);calls.push('auth');auth++;
      return opts.deny||(opts.revokedAfter&&auth>1)?null:actor;}},
    budget:{async reserve(s,lane){check(s);calls.push('budget:'+lane);return opts.budget!==false;}},
    workflow:{
      applyAvailable:false,
      async prepare(s,c){check(s);assert.deepEqual(c,command);calls.push('prepare');
        if(opts.throws)throw Error('internal sensitive data');return opts.blocked?{kind:'blocked'}:{kind:'prepared',quote};},
      async issue(s,c){check(s);assert.deepEqual(c,command);calls.push('issue');return {kind:'issued',proposal:p};},
      async record(s,c){assert.deepEqual(s,{orderId:id,actorId:actor.id,sessionHash,proposalId});
        assert.equal(c.proposalDigest,p.digest);calls.push('record:'+c.action);
        return {kind:'recorded',state:c.action==='approve'?'pending':c.action==='cancel'?'cancelled':'rejected',sequence:1};},
      async read(s){check(s);calls.push('read');return {kind:'current',proposalId,proposalDigest:p.digest,
        role,state:'pending',ownerApproved:false,performerApproved:false,previousLocation:old,nextLocation:next,
        oldCallOut:100000,newCallOut:100000,currency:'RUB',expiresAtMs:1000,observedAtMs:300,
        canApproveOrReject:true,canCancel:true,canApply:false};}
    }
  };return {d,calls};
}
test('only explicit primary schema-ready rollout registers four authenticated routes, never apply',()=>{
  const ready={enabled:true,schemaReady:true,production:true,sandbox:false};
  const path=ORDER_LOCATION_PATH.replace(':id',id);
  for(const config of [{...ready,enabled:false},{...ready,schemaReady:false},{...ready,production:false},{...ready,sandbox:true}]){
    const r=new Router();registerOrderLocationRoutes(r,fixture().d,config);assert.equal(r.match('GET',path),null);
  }
  const r=new Router();registerOrderLocationRoutes(r,fixture().d,ready);
  for(const [method,suffix] of [['GET',''],['POST','/prepare'],['POST','/issue'],['POST','/decision']]){
    assert.equal(r.match(method,path+suffix)?.route.auth,true);
  }
  assert.equal(r.match('POST',path+'/apply'),null);
});
test('strict authenticated prepare and issue expose only safe advisory projections',async()=>{
  for(const [run,kind] of [[prepareOrderLocation,'prepared'],[issueOrderLocation,'issued']] as const){
    const f=fixture(),v=await run(ctx(command),f.d);assert.equal(v.kind,kind);
    const raw=JSON.stringify(v);for(const secret of [sessionHash,owner,performer,'orderRevision','tariffRevision'])assert.ok(!raw.includes(secret));
    assert.deepEqual(f.calls,['auth','budget:'+(kind==='prepared'?'prepare':'issue'),kind==='prepared'?'prepare':'issue','auth']);
  }
});
test('strict body disallows identity, price and unknown action fields',async()=>{
  const f=fixture();
  for(const body of [{...command,actorId:owner},{...command,callOut:1},{...command,location:{...next,price:1}},
    {...command,location:{...next,lat:0,lng:0}}]){
    assert.deepEqual(await prepareOrderLocation(ctx(body),f.d),{kind:'unavailable'});
  }
  assert.deepEqual(await decideOrderLocation(ctx({...decision,action:'apply'}),f.d),{kind:'unavailable'});
  assert.deepEqual(await decideOrderLocation(ctx({...decision,sessionHash}),f.d),{kind:'unavailable'});
  assert.deepEqual(f.calls,[]);
});
test('performer cannot issue or prepare but can read and decide',async()=>{
  const u=user(performer,['master']),f=fixture({actor:u});
  assert.deepEqual(await issueOrderLocation(ctx(command,u),f.d),{kind:'unavailable'});
  assert.deepEqual(await prepareOrderLocation(ctx(command,u),f.d),{kind:'unavailable'});
  assert.equal((await readOrderLocation(ctx(undefined,u),f.d)).kind,'current');
  assert.equal((await decideOrderLocation(ctx(decision,u),f.d)).kind,'recorded');
  assert.deepEqual(f.calls,['auth','budget:read','read','auth','auth','budget:approve','record:approve','auth']);
});
test('rejection and cancellation reserve separate withdrawal lane',async()=>{
  for(const action of ['reject','cancel']){
    const f=fixture();assert.equal((await decideOrderLocation(ctx({...decision,action}),f.d)).kind,'recorded');
    assert.deepEqual(f.calls,['auth','budget:withdraw','record:'+action,'auth']);
  }
});
test('rejects query tokens, noncanonical bearers, invalid body and staff/driver roles before service',async()=>{
  const f=fixture();
  for(const c of [ctx(command,user(),{query:'token='+token}),ctx(command,user(),{authorization:'Bearer '+sessionHash}),
    ctx(command,user(),{authorization:'bearer '+token}),ctx(command,user(),{type:'text/plain'}),
    ctx(command,user(),{raw:'x'.repeat(2049)}),ctx(command,user(owner,['client','admin'])),
    ctx(command,user(owner,['driver'])),ctx(command,null)]){
    assert.deepEqual(await prepareOrderLocation(c,f.d),{kind:'unavailable'});
  }
  assert.deepEqual(f.calls,[]);
});
test('revoked or mismatched live auth and denied budget never call service',async()=>{
  for(const opts of [{deny:true},{actor:user(performer,['master'])},{budget:false}]){
    const f=fixture(opts);assert.deepEqual(await prepareOrderLocation(ctx(command),f.d),{kind:'unavailable'});
    assert.ok(!f.calls.includes('prepare'));
  }
});
test('post-write revocation, blocked results and internal errors return indistinguishable unavailable',async()=>{
  for(const opts of [{revokedAfter:true},{blocked:true},{throws:true}]){
    const f=fixture(opts);assert.deepEqual(await prepareOrderLocation(ctx(command),f.d),{kind:'unavailable'});
    assert.ok(f.calls.includes('prepare'));
  }
});
