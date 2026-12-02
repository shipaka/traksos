import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createConsultTariffPasswordFlow,decodePasswordConfirmation,TARIFF_PASSWORD_PATH,type PasswordPromptView} from '../../web/src/screens/consultTariffPasswordFlow.ts';
const actorId='00000000-0000-4000-8000-000000000001',review={settingsAuditId:'101',pricingDigest:'a'.repeat(64),lastDecisionId:null};
const password='synthetic-password',confirmation='A'.repeat(43);
const valid={kind:'confirmation',confirmation};
function fixture(){
  let generation='g1',active=true,view:PasswordPromptView|null=null,postResult:unknown=valid,hold:Promise<unknown>|null=null;
  const calls:{path:string;body:unknown}[]=[];
  const d={currentGrant:()=>({actorId,sessionMarker:'s1',generation}),active:()=>active,changed:(v:PasswordPromptView|null)=>{view=v;},
    async post(path:string,body:unknown){calls.push({path,body});return hold?await hold:postResult;}};
  return {d,f:createConsultTariffPasswordFlow(d,true),calls,get view(){return view;},change:()=>{generation='g2';},off:()=>{active=false;},bad:()=>{postResult={kind:'unavailable'};},hold:(p:Promise<unknown>)=>{hold=p;}};
}
test('exact canonical confirmation response only, not errors or extra fields',()=>{
  assert.equal(decodePasswordConfirmation(valid),confirmation);
  for(const v of [{...valid,actorId},{...valid,confirmation:'A'.repeat(42)+'B'},{kind:'unavailable'},null])assert.equal(decodePasswordConfirmation(v),null);
});
test('default-off and explicit confirm required before password submit',async()=>{
  const f=fixture();assert.equal(await createConsultTariffPasswordFlow(f.d).confirm(review,'approve'),null);
  await f.f.submit(password);assert.equal(f.calls.length,0);
});
test('submit sends exact password request once; view carries no secret',async()=>{
  const f=fixture(),result=f.f.confirm(review,'approve');
  assert.deepEqual(f.view,{review,decision:'approve',busy:false});assert.ok(!JSON.stringify(f.view).includes(password));
  await f.f.submit(password);assert.equal(await result,confirmation);assert.equal(f.view,null);
  await f.f.submit(password);assert.deepEqual(f.calls,[{path:TARIFF_PASSWORD_PATH,body:{review,decision:'approve',confirmed:true,password}}]);
});
test('cancel and stale scope before submit never send',async()=>{
  const f=fixture(),a=f.f.confirm(review,'revoke');f.f.cancel();assert.equal(await a,null);
  const b=f.f.confirm(review,'approve');f.change();await f.f.submit(password);assert.equal(await b,null);assert.equal(f.calls.length,0);
});
test('late response after cancellation or generation change never authorizes',async()=>{
  for(const cancel of [true,false]){
    const f=fixture();let resolve!:(v:unknown)=>void;f.hold(new Promise(r=>{resolve=r;}));
    const a=f.f.confirm(review,'approve'),submitted=f.f.submit(password);assert.equal(f.view?.busy,true);
    if(cancel){f.f.cancel();assert.equal(await a,null);}else f.change();
    assert.equal(await f.f.confirm(review,'revoke'),null);
    resolve(valid);await submitted;assert.equal(await a,null);assert.equal(f.view,null);
  }
});
test('negative result clears prompt and requires new explicit confirmation',async()=>{
  const f=fixture();f.bad();const a=f.f.confirm(review,'approve');await f.f.submit(password);
  assert.equal(await a,null);await f.f.submit(password);assert.equal(f.calls.length,1);
});
