import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router,HttpError,type AuthUser,type Ctx} from '../src/http/router.ts';
import {registerOrderContactDriverRoutes,type ContactDriverHttpPolicy} from '../src/http/orderContactDriverRoutes.ts';
import type {DriverContactView} from '../src/services/orderContactDriverView.ts';
import type {OrderContactCommand} from '../src/services/orderContactLifecycle.ts';
import {sha256} from '../src/util.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const orderId=id(1),ownerId=id(2),driverId=id(3),token='a'.repeat(43),path='/api/orders/'+orderId+'/contact-driver';
const owner:AuthUser={id:ownerId,phone:'hidden',name:null,roles:['client'],status:'active',owner_id:null};
const driver:AuthUser={...owner,id:driverId,roles:['driver'],owner_id:ownerId};
const proposal={orderId,scopeEpoch:'g1',assignmentId:id(4),requestId:id(5),contactId:driverId,role:'driver',
 action:'propose',expectedRevision:0,expiresAt:2000} as const;
const revoke={...proposal,action:'revoke',expectedRevision:2,requestId:id(6)} as const;
const empty:DriverContactView={orderId,scopeEpoch:'g1',contactId:driverId,viewer:'owner',state:'empty',
 assignmentId:null,revision:0,expiresAt:null,canPropose:true,canAccept:false,canRevoke:false};
function fixture(enabled=true){
  const router=new Router();let current:AuthUser|null=owner,view:unknown=empty,auths=0,reads=0,writes=0;
  let denyDisclosure=false,denyBudget=false,denyAdmission=false,dropFinal=false,badAck=false,admissions=0;
  const lanes:string[]=[];
  const policy:ContactDriverHttpPolicy={
    async admit(a,_id,_lane){admissions++;assert.equal(a.sessionHash,sha256(token));return !denyAdmission;},
    async reserve(_a,_id,lane){lanes.push(lane);return !denyBudget;},
    async disclose(){return !denyDisclosure;}
  };
  const mounted=registerOrderContactDriverRoutes(router,{enabled,policy,
    auth:{async authenticate(t){assert.equal(t,token);auths++;return dropFinal&&auths>1?null:current;}},
    view:{async read(){reads++;return view as DriverContactView;}},
    lifecycle:{async execute(_a,raw){writes++;const c=raw as OrderContactCommand;
      return {assignmentId:c.assignmentId,requestId:badAck?id(99):c.requestId,recordedAction:c.action,recordedRevision:c.expectedRevision+1};}}
  });
  async function call(method:'GET'|'POST',body?:unknown,override:Partial<Ctx>={}){
    const m=router.match(method,path);if(!m)throw Error('route missing');
    const ctx={params:m.params,query:new URLSearchParams(),headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      user:current,body:body??{},rawBody:method==='GET'?'':JSON.stringify(body??{}),...override} as Ctx;
    return m.route.handler(ctx);
  }
  return {router,mounted,call,lanes,reads:()=>reads,writes:()=>writes,admissions:()=>admissions,
    use:(u:AuthUser)=>{current=u;},setView:(v:unknown)=>{view=v;},denyDisclosure:()=>{denyDisclosure=true;},
    denyBudget:()=>{denyBudget=true;},denyAdmission:()=>{denyAdmission=true;},dropFinal:()=>{dropFinal=true;},
    badAck:()=>{badAck=true;}};
}
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
test('disabled registrar does not mount routes',()=>{
  const f=fixture(false);assert.equal(f.mounted,false);assert.equal(f.router.match('GET',path),null);
  assert.equal(f.router.match('POST',path),null);
});
test('owner read returns only the exact current view',async()=>{
  const f=fixture();assert.deepEqual(await f.call('GET'),empty);
  assert.deepEqual(f.lanes,['read']);assert.equal(f.admissions(),3);
  assert.equal(f.router.match('GET',path)?.route.auth,true);
});
test('reject token/query and inconsistent router identity before service access',async()=>{
  const f=fixture();
  for(const override of [{headers:{authorization:'Bearer bad'}},{query:new URLSearchParams('actorId=x')},{user:driver}])
    await assert.rejects(f.call('GET',undefined,override),status(404));
  assert.equal(f.reads(),0);
});
test('strict DTO rejects extra sensitive fields and inconsistent controls',async()=>{
  for(const v of [{...empty,phone:'secret'},{...empty,canAccept:true},{...empty,orderId:id(99)}]){
    const f=fixture();f.setView(v);await assert.rejects(f.call('GET'),status(404));
  }
});
test('owner proposal and separate driver withdrawal lane return exact receipt',async()=>{
  const f=fixture();assert.deepEqual(await f.call('POST',proposal),
    {assignmentId:proposal.assignmentId,requestId:proposal.requestId,recordedRevision:1,recordedAction:'propose'});
  f.use(driver);const {expiresAt:_,...command}=revoke;
  assert.equal((await f.call('POST',command) as {recordedAction:string}).recordedAction,'revoke');
  assert.deepEqual(f.lanes,['change','withdraw']);assert.equal(f.writes(),2);
});
test('route/body and role binding rejects invalid commands and extra fields',async()=>{
  const f=fixture();
  await assert.rejects(f.call('POST',{...proposal,orderId:id(99)}),status(404));
  await assert.rejects(f.call('POST',{...proposal,role:'payer'}),status(404));
  await assert.rejects(f.call('POST',{...proposal,actorId:ownerId}),status(400));
  f.use(driver);await assert.rejects(f.call('POST',proposal),status(404));
  assert.equal(f.writes(),0);
});
test('independent admission and budget block before database command',async()=>{
  const f=fixture();f.denyAdmission();await assert.rejects(f.call('POST',proposal),status(404));assert.equal(f.writes(),0);
  const g=fixture();g.denyBudget();await assert.rejects(g.call('POST',proposal),status(429));assert.equal(g.writes(),0);
});
test('postcommit disclosure, session loss and mismatched ACK suppress result without retry',async()=>{
  for(const mode of ['denyDisclosure','dropFinal','badAck'] as const){
    const f=fixture();f[mode]();await assert.rejects(f.call('POST',proposal),status(503));assert.equal(f.writes(),1);
  }
  const f=fixture();f.dropFinal();await assert.rejects(f.call('GET'),status(503));assert.equal(f.reads(),1);
});
test('reject oversized or non-JSON command',async()=>{
  const f=fixture();
  await assert.rejects(f.call('POST',proposal,{rawBody:'x'.repeat(4097)}),status(400));
  await assert.rejects(f.call('POST',proposal,{headers:{authorization:'Bearer '+token,'content-type':'text/plain'}}),status(400));
  assert.equal(f.writes(),0);
});
