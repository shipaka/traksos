import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import {Router} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {createIncidentRecoveryBatchModule,type IncidentRecoveryBatchModulePolicy} from '../src/http/incidentRecoveryBatchModule.ts';
const ownerId='11111111-1111-1111-1111-111111111111',deploymentId='22222222-2222-2222-2222-222222222222';
const path='/api/admin/owner-attention/incident-recovery/batch';
const lane={windowSeconds:60,global:100,owner:50,session:25};
const p:IncidentRecoveryBatchModulePolicy={enabled:true,permanentOwnerId:ownerId,deploymentId,
  runtime:{database:'traksos',login:'incident_runtime',oid:'12345'},reviewWithinMs:60000,criticalAfterMs:60000,
  lanes:{run:{...lane},receipt:{...lane},capability:{...lane}},verifyProtectedStorageLocked:async()=>true};
function fixture(){
  let txs=0,primary=true,superuser=false,effective=p.runtime.login,login=p.runtime.login;
  let ready=true,checks=0,wrongOid=false;
  const q={query:async()=>[],one:async(sql:string)=>{
    if(!sql.includes('current_database()'))throw Error('unexpected query');
    return {database:p.runtime.database,login,effective,oid:wrongOid?'12346':p.runtime.oid,primary,superuser,isolation:'read committed'};
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{txs++;return fn(q);}} as unknown as Db;
  const policy={...p,verifyProtectedStorageLocked:async(_q:Queryable,scope:{deploymentId:string;ownerId:string})=>{
    checks++;assert.deepEqual(scope,{deploymentId,ownerId});return ready;
  }};
  return {db,policy,txs:()=>txs,checks:()=>checks,deny:()=>{ready=false;},replica:()=>{primary=false;},
    superuser:()=>{superuser=true;},switchRole:()=>{effective='other';},wrongLogin:()=>{login='other';},wrongOid:()=>{wrongOid=true;}};
}
const absent=(r:Router)=>!r.match('GET',path+'/capability')&&!r.match('POST',path)&&!r.match('POST',path+'/receipt');
test('default-off, invalid settings and missing storage verifier do not mount',()=>{
  const f=fixture();
  assert.equal(createIncidentRecoveryBatchModule(f.db),null);
  assert.equal(createIncidentRecoveryBatchModule(f.db,{...p,enabled:false}),null);
  assert.equal(createIncidentRecoveryBatchModule(f.db,{...p,reviewWithinMs:0}),null);
  assert.equal(createIncidentRecoveryBatchModule(f.db,{...p,lanes:{...p.lanes,run:{...lane,session:1}}}),null);
  assert.equal(f.txs(),0);
});
test('explicit mount registers exactly three existing routes only after gate',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),r=new Router(),m=createIncidentRecoveryBatchModule(f.db,f.policy)!;
  assert.equal(absent(r),true);assert.equal(f.txs(),0);
  assert.equal(await m.mount(r),true);
  assert.deepEqual(r.match('GET',path+'/capability')?.route.auth,['admin']);
  assert.deepEqual(r.match('POST',path)?.route.auth,['admin']);
  assert.deepEqual(r.match('POST',path+'/receipt')?.route.auth,['admin']);
  assert.equal(f.checks(),2);assert.equal(await m.mount(r),false);assert.equal(f.txs(),1);
});
test('storage gate and database identity mismatches leave all routes absent',async()=>{
  if(config.sandboxInstance)return;
  for(const kind of ['deny','replica','superuser','switchRole','wrongLogin','wrongOid'] as const){
    const f=fixture(),r=new Router();f[kind]();
    assert.equal(await createIncidentRecoveryBatchModule(f.db,f.policy)!.mount(r),false);
    assert.equal(absent(r),true);
  }
});
test('existing route conflict does not replace route or register other routes',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),r=new Router(),handler=()=>({original:true});r.post(path,['admin'],handler);
  assert.equal(await createIncidentRecoveryBatchModule(f.db,f.policy)!.mount(r),false);
  assert.equal(r.match('POST',path)?.route.handler,handler);
  assert.equal(r.match('GET',path+'/capability'),null);assert.equal(r.match('POST',path+'/receipt'),null);assert.equal(f.txs(),0);
});
test('post-gate denial leaves routes absent',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),r=new Router();let n=0;
  const policy={...f.policy,verifyProtectedStorageLocked:async()=>++n===1};
  assert.equal(await createIncidentRecoveryBatchModule(f.db,policy)!.mount(r),false);
  assert.equal(absent(r),true);
});
test('runtime identity and storage scope copied at composition',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),r=new Router(),policy={...f.policy,runtime:{...p.runtime}};
  const m=createIncidentRecoveryBatchModule(f.db,policy)!;
  policy.runtime.login='other';policy.permanentOwnerId=deploymentId;
  assert.equal(await m.mount(r),true);
});
test('later storage denial is enforced by actual V capability path',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),r=new Router();
  assert.equal(await createIncidentRecoveryBatchModule(f.db,f.policy)!.mount(r),true);
  f.deny();
  const result=await r.match('GET',path+'/capability')!.route.handler({
    user:{id:ownerId,status:'active',owner_id:null,roles:['admin']},
    headers:{authorization:'Bearer '+'a'.repeat(43)},query:new URLSearchParams()
  });
  assert.deepEqual(result,{status:'unavailable'});
});
