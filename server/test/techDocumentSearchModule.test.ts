import assert from 'node:assert/strict';
import test from 'node:test';
import type {Db,Queryable} from '../src/db/index.ts';
import {liveTechDocumentRoles} from '../src/services/techDocumentSearchAuthority.ts';
import {PgTechDocumentSearchAdmission,techDocumentAccountSlot} from '../src/services/techDocumentSearchAdmission.ts';
import {approvedTechDocumentRelease,prepareTechDocumentSearchModule,type TechDocumentReleaseEvidence} from '../src/services/techDocumentSearchModule.ts';
import {classifyTechDocumentIngress,guardTechDocumentIngress} from '../src/http/techDocumentSearchIngress.ts';
const id='00000000-0000-4000-8000-000000000001',actor={userId:id,sessionId:'a'.repeat(64)},key=Buffer.alloc(32,9);
const evidence:TechDocumentReleaseEvidence={reviewedBuild:true,schemaPrivilegesReviewed:true,actualRightsProviderVerified:true,
  canonicalAccountPolicyVerified:true,lockOrderAndRevocationVerified:true,networkIngressInstalled:true,privacyReviewed:true,browserAndroidAccepted:true,ciGreen:true};
const policy={accountAllowed:()=>true,async canAct(){return false;},async verifyCommand(){return false;},async verifyCurrent(){return false;}};
function fixture(){
  let role='master',approved=true,session=true,enabled=true,global=true,local=true,commits=0,rollbacks=0;
  const charges:unknown[][]=[];
  const q={async one(sql:string,args:unknown[]=[]){
    if(sql.includes('from users'))return {id,phone:'',roles:[role]};
    if(sql.includes('from sessions'))return session?{ok:1}:null;
    if(sql.includes('from performer_profiles'))return {kind:role,verification:approved?'approved':'pending'};
    if(sql.includes('clock_timestamp'))return {bucket:'200'};
    if(sql.includes('insert into tech_document_search_admission')){charges.push(args);return (args[0]===1024?global:local)?{used:1}:null;}
    throw Error('unexpected query');
  }} as unknown as Queryable;
  const db={driver:'pg',async tx(fn:(q:Queryable)=>Promise<unknown>){try{const v=await fn(q);commits++;return v;}catch(e){rollbacks++;throw e;}}} as unknown as Db;
  const gate=new PgTechDocumentSearchAdmission(db,()=>enabled,key,policy);
  return {q,db,gate,charges,stats:()=>[commits,rollbacks],role:(v:string)=>{role=v;},approved:(v:boolean)=>{approved=v;},
    session:(v:boolean)=>{session=v;},enabled:(v:boolean)=>{enabled=v;},global:(v:boolean)=>{global=v;},local:(v:boolean)=>{local=v;}};
}
test('all release evidence mandatory; sandbox never prepares module',async()=>{
  for(const k of Object.keys(evidence))assert.equal(approvedTechDocumentRelease({...evidence,[k]:false}),false,k);
  assert.equal(approvedTechDocumentRelease(null),false);
  const f=fixture();
  const o={db:f.db,auth:{async authenticate(){return null;}},sandbox:true,evidence:()=>evidence,policy,admissionKey:key,
    async networkAdmit(){return false;}};
  assert.equal(await prepareTechDocumentSearchModule(o),null);assert.deepEqual(f.stats(),[0,0]);
  assert.equal(await prepareTechDocumentSearchModule({...o,sandbox:false,evidence:()=>null}),null);assert.deepEqual(f.stats(),[0,0]);
});
test('single live professional role needs actual approved profile and session',async()=>{
  const f=fixture();
  assert.deepEqual(await liveTechDocumentRoles(f.q,actor,policy.accountAllowed),['master']);
  f.approved(false);assert.equal(await liveTechDocumentRoles(f.q,actor,policy.accountAllowed),null);
  f.role('client');assert.deepEqual(await liveTechDocumentRoles(f.q,actor,policy.accountAllowed),['client']);
  f.session(false);assert.equal(await liveTechDocumentRoles(f.q,actor,policy.accountAllowed),null);
});
test('canonical account policy denial is not bypassed by role',async()=>{
  const f=fixture();assert.equal(await liveTechDocumentRoles(f.q,actor,()=>false),null);
  assert.equal(await liveTechDocumentRoles(f.q,{...actor,sessionId:'bad'},policy.accountAllowed),null);
});
test('search/source use bounded pseudonymous slots and one DB clock',async()=>{
  const f=fixture(),slot=techDocumentAccountSlot(id,key);
  assert.ok(slot>=0&&slot<1024);assert.equal(slot,techDocumentAccountSlot(id,key));
  assert.equal(await f.gate.admit(actor),true);
  assert.deepEqual(f.charges,[[slot,'200',12],[1024,'200',120]]);
  assert.deepEqual(f.stats(),[1,0]);
});
test('global denial rolls back; local denial avoids global charge',async()=>{
  const f=fixture();f.global(false);assert.equal(await f.gate.admit(actor),false);
  assert.equal(f.charges.length,2);assert.deepEqual(f.stats(),[0,1]);
  const g=fixture();g.local(false);assert.equal(await g.gate.admit(actor),false);assert.equal(g.charges.length,1);assert.deepEqual(g.stats(),[0,1]);
});
test('expired or disabled access does not consume quota',async()=>{
  const f=fixture();f.session(false);assert.equal(await f.gate.admit(actor),false);assert.deepEqual(f.charges,[]);
  const g=fixture();g.enabled(false);assert.equal(await g.gate.admit(actor),false);assert.deepEqual(g.stats(),[0,0]);
});
const headers={authorization:'Bearer '+'a'.repeat(43),'content-type':'application/json'};
const search='/api/techbase/documents/search',source='/api/techbase/documents/source';
test('exact pre-body routes and bounded limits, unrelated routes untouched',async()=>{
  assert.deepEqual(classifyTechDocumentIngress('POST',search),{lane:'search',bodyLimit:4096});
  assert.deepEqual(classifyTechDocumentIngress('POST',source),{lane:'source',bodyLimit:1024});
  const gate={enabled:()=>true,async admitBeforeBody(){return true;}};
  assert.equal(await guardTechDocumentIngress('GET','/api/techbase',headers,gate),null);
  await assert.rejects(guardTechDocumentIngress('GET',search,headers,gate));
  await assert.rejects(guardTechDocumentIngress('POST',source,{...headers,'content-length':'1025'},gate));
  await assert.rejects(guardTechDocumentIngress('POST',source,{...headers,'content-length':'10','transfer-encoding':'chunked'},gate));
});
test('network denial and readiness change refuse before body',async()=>{
  await assert.rejects(guardTechDocumentIngress('POST',search,headers,{enabled:()=>true,async admitBeforeBody(){return false;}}));
  let ready=true;
  await assert.rejects(guardTechDocumentIngress('POST',search,headers,{enabled:()=>ready,async admitBeforeBody(){ready=false;return true;}}));
});
