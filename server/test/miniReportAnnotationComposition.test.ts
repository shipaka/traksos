import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {composeMiniAnnotationPilot,registerMiniAnnotationPilot,resolveMiniAnnotationAccount,
  type MiniAnnotationCompositionDependencies} from '../src/services/miniReportAnnotationComposition.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const binding={ownerId:id(1),accountId:id(2),credentialHash:'a'.repeat(64)};
const target={actorId:id(1),reportOwnerId:id(1),reportId:id(3)};
function setup(){
  const state={pilot:true,subscription:true,sandbox:false,schema:true,
    account:id(2),active:true,permissionOverride:undefined as string|undefined,
    epoch:'epoch-7',changeFinal:false,actions:[] as string[],calls:[] as string[],
    accounts:[{ownerId:id(1),accountId:id(2)}]};
  const q={async one(sql:string){
    if(sql.includes('from users')){state.calls.push('user');return {
      id:id(1),owner_id:null,roles:['client'],status:'active',
      deleted_at:null,delete_requested_at:null,admin_preview_until:null};}
    if(sql.includes('from mini_subscriptions')){state.calls.push('subscription');
      return {owner_id:id(1),account_id:state.account,active:state.active};}
    if(sql.includes('from mini_private_reports')){state.calls.push('report');return {
      owner_id:id(1),id:id(3),payload_text:'{}',garage_vehicle_id:id(4),
      garage_trailer_id:null,diagnostic_order_id:null};}
    if(sql.includes('from vehicles')){state.calls.push('asset');return {id:id(4)};}
    throw new Error('unexpected query');
  }} as unknown as Queryable;
  const db={driver:'pg',async query(sql:string,params:unknown[]){
    assert.match(sql,/s\.key_hash=\$1/);assert.match(sql,/s\.revoked_at is null/);
    assert.deepEqual(params,[binding.credentialHash]);state.calls.push('resolve');return state.accounts;
  },async tx(fn:(q:Queryable)=>Promise<unknown>){return fn(q);}} as unknown as Db;
  const deps:MiniAnnotationCompositionDependencies={
    pilotEnabled:()=>state.pilot,subscriptionsEnabled:()=>state.subscription,
    sandboxInstance:()=>state.sandbox,schemaReady:()=>state.schema,
    async lockedPermission(_q,t){
      state.actions.push(t.permission);
      return {...t,organizationId:id(5),
        permission:state.permissionOverride??t.permission,
        authorityEpoch:state.changeFinal&&state.actions.length>1?'epoch-8':state.epoch};
    },rateAllowed:async()=>true,processPhoto:async()=>null,keys:()=>null,keyVersion:'v1',
  };
  return {state,db,deps,q,options:composeMiniAnnotationPilot(db,deps)};
}
test('canonical subscription resolver rejects malformed hash and ambiguous account',async()=>{
  const h=setup();
  assert.equal(await resolveMiniAnnotationAccount(h.db,'invalid'),null);
  assert.deepEqual(h.state.calls,[]);
  assert.deepEqual(await resolveMiniAnnotationAccount(h.db,binding.credentialHash),
    {ownerId:binding.ownerId,accountId:binding.accountId});
  h.state.accounts.push({ownerId:id(8),accountId:id(9)});
  assert.equal(await resolveMiniAnnotationAccount(h.db,binding.credentialHash),null);
});
test('disabled pilot does not register routes or resolve credentials',async()=>{
  for(const field of ['pilot','subscription','schema','sandbox'] as const){
    const h=setup();h.state[field]=field==='sandbox';
    const router=new Router();
    assert.equal(registerMiniAnnotationPilot(router,h.db,h.deps),false);
    assert.equal(await h.options.resolveAccount(binding.credentialHash),null);
    assert.deepEqual(h.state.calls,[]);
    assert.equal(router.match('GET','/api/mini/private-reports/'+target.reportId+'/annotations'),null);
  }
});
test('independent exact permission for each action, never implicit append permission',async()=>{
  const h=setup();const s=h.options.servicesFor(binding);
  assert.ok(await s.append.lockedAuthority(h.q,target));
  assert.ok(await s.ingest.lockedAuthority(h.q,target));
  assert.deepEqual(await s.history.lockedHistoryAuthority(h.q,target),{
    ...target,organizationId:id(5),scope:{kind:'truck',id:id(4)},authorityEpoch:'epoch-7',permission:'history',
  });
  assert.equal((await s.access.lockedPhotoAuthority(h.q,target,'read') as {permission:string}).permission,'read');
  assert.equal((await s.access.lockedPhotoAuthority(h.q,target,'revoke') as {permission:string}).permission,'revoke');
  assert.deepEqual(h.state.actions,['append','upload','history','read','revoke']);
  h.state.permissionOverride='append';
  assert.equal(await s.history.lockedHistoryAuthority(h.q,target),null);
  assert.equal(await s.ingest.lockedAuthority(h.q,target),null);
});
test('exact preflight account binding and current live gate fence',async()=>{
  const h=setup();const s=h.options.servicesFor(binding);
  h.state.account=id(9);
  assert.equal(await s.append.lockedAuthority(h.q,target),null);
  assert.deepEqual(h.state.actions,[]);
  h.state.account=binding.accountId;h.state.pilot=false;
  assert.equal(await s.append.lockedAuthority(h.q,target),null);
  assert.equal(await s.history.lockedHistoryAuthority(h.q,target),null);
});
test('upload preflight checks independent permission twice and denies changed epoch',async()=>{
  const h=setup();
  assert.equal(await h.options.uploadPreflight({...binding,reportId:target.reportId}),true);
  assert.deepEqual(h.state.actions,['upload','upload']);
  const changed=setup();changed.state.changeFinal=true;
  assert.equal(await changed.options.uploadPreflight({...binding,reportId:target.reportId}),false);
  const denied=setup();denied.state.permissionOverride='append';
  assert.equal(await denied.options.uploadPreflight({...binding,reportId:target.reportId}),false);
});
