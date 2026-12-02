import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {createCounterpartyWorkspace as create,type CounterpartyWorkspaceConfig,type WorkspaceGrantBinding} from '../src/services/counterpartyWorkspaceComposition.ts';
import {counterpartyKeyFingerprint} from '../src/services/counterpartyCurrentAuthority.ts';
import {invoiceGrantCommandDigest,type InvoiceGrantCommand} from '../src/services/counterpartyInvoiceGrantStore.ts';
import type {SignedInvoiceGrantDecision} from '../src/services/counterpartyInvoiceGrantApproval.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const exporter=generateKeyPairSync('ed25519'),current=generateKeyPairSync('ed25519'),signer=generateKeyPairSync('ed25519');
const scope=id(1),oldScope=id(2);
const revoke:InvoiceGrantCommand={target:{actorId:id(3),sessionHash:'a'.repeat(64),paymentId:id(4),
  orderId:id(5),scopeId:oldScope,counterpartyId:'tochka-invoice:'+id(4),snapshotDigest:'b'.repeat(64)},
  expectedEpoch:'1',action:'revoke',expiresAt:null,approvalId:id(6)};
const binding:WorkspaceGrantBinding={scopeId:oldScope,action:'revoke',authorityId:'owner',publicKey:signer.publicKey,maxAgeMs:30000};
function config(bindings:WorkspaceGrantBinding[]=[{...binding}]):CounterpartyWorkspaceConfig{
  return {enabled:true,review:{enabled:true,now:()=>new Date('2026-12-02T10:00:00.000Z'),
    policy:{requiredFields:['inn'],sources:[{sourceId:'registry',fields:['inn'],maxAgeMs:60000}]},
    bindings:[{scopeId:scope,sourceId:'registry',keyId:'source-1',publicKey:exporter.publicKey,maxPackageAgeMs:60000,
      readPackage:async()=>null,authority:{authorityId:'current',publicKey:current.publicKey,maxAgeMs:1000,readAssertion:async()=>null}}],
    readTimeoutMs:1000,maxConcurrentReads:1},
    grants:{enabled:true,deployment:'pilot',bindings,maxConcurrentWrites:1}};
}
function envelope(command=revoke,patch:Partial<SignedInvoiceGrantDecision>={}){
  const payload=Buffer.from(JSON.stringify({format:'traksos-invoice-grant-approval-v2',deployment:'pilot',
    authorityId:'owner',keyFingerprint:counterpartyKeyFingerprint(signer.publicKey),authorityEpoch:'7',
    approvalId:command.approvalId,scopeId:command.target.scopeId,action:command.action,
    commandDigest:invoiceGrantCommandDigest(command),issuedAt:'2026-12-02T10:00:00.000Z',
    expiresAt:'2026-12-02T10:00:30.000Z',...patch}));
  return {payload,signature:sign(null,payload,signer.privateKey)};
}
function fixture(opts:{authority?:boolean;cas?:boolean;wait?:Promise<void>}={}){
  const calls:string[]=[];let consumed=false,transactions=0;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    transactions++;let pending=false;
    const q={one:async(sql:string,p:unknown[])=>{
      if(sql.includes('from traksos_finance_guard.lock_invoice_approval_authority')){
        calls.push('authority');await opts.wait;
        return opts.authority===false?null:{deployment:p[0],scopeId:p[1],action:p[2],authorityId:p[3],keyFingerprint:p[4],epoch:p[5]};
      }
      if(sql.includes('from traksos_finance_guard.consume_invoice_approval')){
        calls.push('consume');if(consumed||pending)return null;
        pending=true;return {approvalId:p[0],commandDigest:p[6]};
      }
      if(sql.includes('from traksos_finance_guard.apply_invoice_grant')){
        calls.push('cas');return opts.cas===false?null:{epoch:p[9]};
      }
      throw Error('Unexpected SQL');
    }} as Queryable;
    const result=await fn(q);if(pending)consumed=true;return result;
  }} as Db;
  return {db,calls,consumed:()=>consumed,transactions:()=>transactions};
}
test('default-off workspace and separately default-off grant writer',()=>{
  const f=fixture(),c=config();
  assert.equal(create(f.db),undefined);
  assert.equal(create(f.db,{enabled:false}),undefined);
  assert.equal(create(f.db,{...c,grants:undefined})?.applyGrant,undefined);
  assert.equal(create(f.db,{...c,grants:{enabled:false}})?.applyGrant,undefined);
  assert.throws(()=>create({driver:'mini'} as Db,c),/PostgreSQL/);
  assert.equal(f.transactions(),0);
});
test('exact historical revoke binding uses policy, receipt and CAS in one transaction',async()=>{
  const f=fixture(),w=create(f.db,config())!;
  assert.ok(w.review);assert.ok(w.applyGrant);
  assert.equal(await w.applyGrant(revoke,envelope()),'2');
  assert.deepEqual(f.calls,['authority','consume','cas']);
  assert.equal(f.transactions(),1);assert.equal(f.consumed(),true);
  await assert.rejects(w.applyGrant(revoke,envelope()),/approval required/);
  assert.deepEqual(f.calls,['authority','consume','cas','authority','consume']);
});
test('unknown scope or action, malformed command and historical issue denied',async()=>{
  const f=fixture(),w=create(f.db,config())!;
  const unknown={...revoke,target:{...revoke.target,scopeId:id(9)}};
  await assert.rejects(w.applyGrant!(unknown,envelope(unknown)),/binding unavailable/);
  const issue={...revoke,action:'issue' as const,expiresAt:'2026-12-02T10:05:00.000Z'};
  await assert.rejects(w.applyGrant!(issue,envelope(issue)),/binding unavailable/);
  await assert.rejects(w.applyGrant!({...revoke,expectedEpoch:'01'},envelope()),/Invalid/);
  assert.throws(()=>create(f.db,config([{...binding,action:'issue'}])),/Invalid workspace grant binding/);
  assert.equal(f.transactions(),0);
});
test('reject either evidence key, duplicate scope/action and same key across different authority IDs',()=>{
  const f=fixture();
  for(const publicKey of [exporter.publicKey,current.publicKey])
    assert.throws(()=>create(f.db,config([{...binding,publicKey}])),/separate/);
  assert.throws(()=>create(f.db,config([binding,binding])),/Duplicate/);
  assert.throws(()=>create(f.db,config([binding,{...binding,scopeId:scope,authorityId:'other'}])),/different authorities/);
});
test('denied live policy and failed CAS never acknowledge a grant or consume outside transaction',async()=>{
  const a=fixture({authority:false}),b=fixture({cas:false});
  await assert.rejects(create(a.db,config())!.applyGrant!(revoke,envelope()),/approval required/);
  assert.deepEqual(a.calls,['authority']);assert.equal(a.consumed(),false);
  await assert.rejects(create(b.db,config())!.applyGrant!(revoke,envelope()),/reconcile/);
  assert.deepEqual(b.calls,['authority','consume','cas']);assert.equal(b.consumed(),false);
});
test('global bounded slot stays occupied through actual transaction settlement',async()=>{
  let release!:()=>void;
  const wait=new Promise<void>(r=>release=r),f=fixture({wait});
  const apply=create(f.db,config())!.applyGrant!;
  const pending=apply(revoke,envelope());
  await assert.rejects(apply(revoke,envelope()),/capacity unavailable/);
  release();assert.equal(await pending,'2');
  await assert.rejects(apply(revoke,envelope()),/approval required/);
  assert.equal(f.transactions(),2);
});
test('startup binding mutations cannot redirect a signed decision',async()=>{
  const f=fixture(),b={...binding},bindings=[b],w=create(f.db,config(bindings))!;
  b.scopeId=id(9);b.publicKey=exporter.publicKey;bindings.length=0;
  assert.equal(await w.applyGrant!(revoke,envelope()),'2');
});
