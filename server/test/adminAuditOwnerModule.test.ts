import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerAdminAuditOwnerModule as register,type AdminAuditOwnerModuleOptions} from '../src/http/adminAuditOwnerModule.ts';
import {AUDIT_OWNER_GRANT_PATH as grantPath,AUDIT_OWNER_BOUND_READ_PATH as readPath} from '../src/http/adminAuditOwnerGrantRoutes.ts';
import {ADMIN_AUDIT_SIGNAL_PATH as legacy} from '../src/http/adminAuditSignalRoutes.ts';
import {adminAuditEvidenceCommitment,adminAuditEvidenceMessage,type AuditEvidenceAttestation} from '../src/services/adminAuditEvidence.ts';
import type {ProtectedAuditOwnerPolicy} from '../src/services/adminAuditOwnerAuthority.ts';
import type {AuditObservation} from '../src/domain/adminAuditSignals.ts';
const id='00000000-0000-4000-8000-000000000001';
const window={fromMs:100,toMs:200,policy:{revision:'p1',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const rows:AuditObservation[]=[{id:'1',actorId:id,action:'user.roles',target:'redacted',occurredAtMs:150}];
const hidden={status:'not_available'};
function fixture(){
  let now=210,live=true,epoch='e1',keyLive=true,budgetLive=true,readCount=0;
  let actualRows=rows;
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const unsigned:Omit<AuditEvidenceAttestation,'signature'>={schema:'admin-audit-evidence-v1',deployment:'synthetic-prod',keyId:'k1',
    fromMs:100,toMs:200,...adminAuditEvidenceCommitment(window,rows)!,issuedAtMs:200,expiresAtMs:500,coverage:'complete',
    writerProvenance:true,historicalAttribution:true,retentionVerified:true};
  let attestation:unknown={...unsigned,signature:sign(null,adminAuditEvidenceMessage(unsigned),privateKey).toString('hex')};
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{
      if(sql.includes('from audit_log')){readCount++;return actualRows.map(r=>({id:r.id,actor_id:r.actorId,action:r.action,section:r.target,at_ms:String(r.occurredAtMs)})) as T[];}
      return [];
    },
    async one<T>(sql:string):Promise<T|null>{
      if(sql.includes('from sessions'))return live?{id,now_ms:String(now)} as T:null;
      if(sql.includes('insert into admin_audit_owner_budget'))return budgetLive?{used:1} as T:null;
      if(sql.includes('as bucket'))return {bucket:'0'} as T;
      if(sql.includes('as now_ms'))return {now_ms:String(now)} as T;
      throw new Error('unexpected SQL');
    }};
  const db:Db={...q,driver:'pg',tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  const policy=():ProtectedAuditOwnerPolicy=>({enabled:true,sandbox:false,ownerId:id,adminPhones:['+79000000001'],moderatorPhones:[],epoch,window});
  const options:AdminAuditOwnerModuleOptions={enabled:true,sandbox:false,grantKey:randomBytes(32),
    budget:{grant:{owner:2,global:3},read:{owner:2,global:3}},nowMs:()=>now,readPolicy:async()=>policy(),
    evidence:{deployment:'synthetic-prod',maxAttestationAgeMs:300,load:async()=>attestation,resolveKey:async()=>keyLive?publicKey:null}};
  const router=new Router();
  const ctx=(body?:unknown):Ctx=>({req:{} as Ctx['req'],params:{},query:new URLSearchParams(),body,user:{
    id,phone:'+79000000001',name:null,roles:['admin'],status:'active',owner_id:null},ip:'127.0.0.1',
    rawBody:body===undefined?'':JSON.stringify(body),headers:{authorization:'Bearer synthetic-token'}});
  const grant=()=>router.match('GET',grantPath)!.route.handler(ctx());
  const read=(proof:unknown)=>router.match('POST',readPath)!.route.handler(ctx({proof}));
  return {db,options,router,grant,read,reads:()=>readCount,register:()=>register(router,db,options),
    revoke:()=>{live=false;},rotate:()=>{epoch='e2';},expire:()=>{now=500;},revokeKey:()=>{keyLive=false;},
    denyBudget:()=>{budgetLive=false;},removeEvidence:()=>{attestation=null;},changeRows:()=>{actualRows=[];}};
}
test('default-off and invalid configuration register no routes',()=>{
  const f=fixture();assert.equal(register(f.router,f.db),'disabled');
  for(const o of [{...f.options,sandbox:true},{...f.options,grantKey:Buffer.alloc(32)},
    {...f.options,budget:{...f.options.budget,read:{owner:3,global:2}}},{...f.options,evidence:{...f.options.evidence,maxAttestationAgeMs:0}}])
    assert.equal(register(f.router,f.db,o),'invalid_configuration');
  assert.equal(register(f.router,{...f.db,driver:'mini'},f.options),'invalid_configuration');
  assert.equal(f.router.match('GET',grantPath),null);assert.equal(f.router.match('POST',readPath),null);
});
test('legacy or existing pair prevents mounting; duplicate registration rejected',()=>{
  const f=fixture();f.router.get(legacy,['admin'],()=>hidden);
  assert.equal(f.register(),'route_conflict');assert.equal(f.router.match('POST',readPath),null);
  const g=fixture();assert.equal(g.register(),'registered');assert.equal(g.register(),'route_conflict');
  assert.equal(g.router.match('GET',legacy),null);
});
test('composed route uses actual signed evidence and returns redacted mapped counts',async()=>{
  const f=fixture();assert.equal(f.register(),'registered');const g=await f.grant();assert.equal(g.status,'available');
  const s=await f.read(g.proof);assert.deepEqual(s,{status:'available',coverage:'mapped_actions_only',fromMs:100,toMs:200,
    counts:{role_change:{warning:1,critical:0},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:0,critical:0}},unattributedEvents:0});
  assert.equal(f.reads(),1);assert.ok(!JSON.stringify(s).includes(g.proof));
});
test('revocation, epoch rotation and budget denial block reading before audit scan',async()=>{
  for(const action of ['revoke','rotate','denyBudget'] as const){
    const f=fixture();f.register();const g=await f.grant();f[action]();
    assert.deepEqual(await f.read(g.proof),hidden);assert.equal(f.reads(),0);
  }
});
test('missing evidence, changed rows, expired evidence or revoked key prevent counts',async()=>{
  for(const action of ['removeEvidence','changeRows','expire','revokeKey'] as const){
    const f=fixture();f.register();const g=await f.grant();f[action]();
    assert.deepEqual(await f.read(g.proof),hidden);
  }
});
