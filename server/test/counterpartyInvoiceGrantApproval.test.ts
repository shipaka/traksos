import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync,sign } from 'node:crypto';
import type { Queryable } from '../src/db/index.ts';
import { counterpartyKeyFingerprint } from '../src/services/counterpartyCurrentAuthority.ts';
import { invoiceGrantCommandDigest,type InvoiceGrantCommand } from '../src/services/counterpartyInvoiceGrantStore.ts';
import { createSignedInvoiceGrantApproval as create,type InvoiceApprovalConfig,type SignedInvoiceGrantDecision } from '../src/services/counterpartyInvoiceGrantApproval.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const keys=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const c:InvoiceGrantCommand={target:{actorId:id(1),sessionHash:'a'.repeat(64),paymentId:id(2),
  orderId:id(3),scopeId:id(4),counterpartyId:'tochka-invoice:'+id(2),snapshotDigest:'b'.repeat(64)},
  expectedEpoch:'0',action:'issue',expiresAt:'2026-12-02T10:10:00.000Z',approvalId:id(5)};
const d:SignedInvoiceGrantDecision={format:'traksos-invoice-grant-approval-v2',deployment:'pilot',
  authorityId:'independent-owner',keyFingerprint:counterpartyKeyFingerprint(keys.publicKey),authorityEpoch:'4',
  approvalId:c.approvalId,scopeId:c.target.scopeId,action:c.action,commandDigest:invoiceGrantCommandDigest(c),
  issuedAt:'2026-12-02T10:00:00.000Z',expiresAt:'2026-12-02T10:00:30.000Z'};
const config:InvoiceApprovalConfig={enabled:true,deployment:'pilot',authorityId:'independent-owner',publicKey:keys.publicKey,
  scopeIds:[c.target.scopeId],actions:['issue','revoke'],maxAgeMs:30000,authorizeCurrent:async()=>true};
function envelope(v:unknown=d,key=keys.privateKey){
  const payload=Buffer.from(JSON.stringify(v));return {payload,signature:sign(null,payload,key)};
}
function fixture(){
  const calls:{sql:string;p:unknown[]}[]=[];
  const used=new Set<string>();let now=Date.parse('2026-12-02T10:00:01.000Z');
  const q={one:async(sql:string,p:unknown[])=>{
    calls.push({sql,p});
    const id=String(p[0]);
    if(used.has(id)||Date.parse(String(p[7]))>now||Date.parse(String(p[8]))<=now)return null;
    used.add(id);return {approvalId:id,commandDigest:p[6]};
  }} as Queryable;
  return {q,calls,clock:(at:string)=>{now=Date.parse(at);}};
}
test('exact signed decision, current independent authority and one-use receipt',async()=>{
  const f=fixture();let auth=0;
  const run=create({...config,authorizeCurrent:async(q,decision)=>{
    assert.equal(q,f.q);assert.ok(Object.isFrozen(decision));auth++;return true;
  }},envelope());
  assert.deepEqual(await run(f.q,c),{approvalId:c.approvalId,commandDigest:d.commandDigest});
  assert.equal(await run(f.q,c),null);assert.equal(auth,2);
  assert.match(f.calls[0]!.sql,/traksos_finance_guard\.consume_invoice_approval\(/);
  assert.doesNotMatch(f.calls[0]!.sql,/insert into/i);
  assert.equal(f.calls[0]!.p[6],d.commandDigest);
  assert.equal(f.calls[0]!.p[10],d.authorityEpoch);
});
test('disabled, invalid signature, wrong deployment, key, authority and unknown fields deny before DB',async()=>{
  const f=fixture();
  const variants=[envelope(d,other.privateKey),envelope({...d,deployment:'other'}),
    envelope({...d,keyFingerprint:'c'.repeat(64)}),envelope({...d,authorityId:'other'}),
    envelope({...d,extra:true}),envelope({...d,expiresAt:'2026-12-02T10:01:00.000Z'})];
  for(const e of variants)assert.equal(await create(config,e)(f.q,c),null);
  assert.equal(await create({enabled:false},envelope())(f.q,c),null);
  assert.equal(await create(undefined,envelope())(f.q,c),null);
  assert.equal(f.calls.length,0);
});
test('all command fields are bound, including expiry, epoch, session and action',async()=>{
  const f=fixture(),run=create(config,envelope());
  for(const change of [{expectedEpoch:'1'},{expiresAt:'2026-12-02T10:09:00.000Z'},
    {approvalId:id(6)},{action:'revoke' as const,expiresAt:null},{target:{...c.target,sessionHash:'c'.repeat(64)}},
    {target:{...c.target,scopeId:id(8)}}]){
    assert.equal(await run(f.q,{...c,...change}),null);
  }
  assert.equal(f.calls.length,0);
});
test('revoked or unauthorized signer cannot consume, authority failure propagates for rollback',async()=>{
  const f=fixture();
  assert.equal(await create({...config,authorizeCurrent:async()=>false},envelope())(f.q,c),null);
  await assert.rejects(create({...config,authorizeCurrent:async()=>{throw Error('authority unavailable');}},envelope())(f.q,c));
  assert.equal(f.calls.length,0);
});
test('database clock rejects future or expired decisions; no local clock fallback',async()=>{
  const f=fixture(),run=create(config,envelope());
  f.clock('2026-12-02T09:59:59.999Z');assert.equal(await run(f.q,c),null);
  f.clock(d.expiresAt);assert.equal(await run(f.q,c),null);
  f.clock(d.issuedAt);assert.ok(await run(f.q,c));
});
test('input envelope and scope policy are copied before use; no mutable decision substitution',async()=>{
  const f=fixture(),e=envelope(),scopeIds=[c.target.scopeId];
  const run=create({...config,scopeIds},e);
  e.payload.fill(0);e.signature.fill(0);scopeIds[0]=id(9);
  assert.ok(await run(f.q,c));
});
test('malformed startup policy and non-Ed25519 public key do not create an enabled adapter',()=>{
  assert.throws(()=>create({...config,scopeIds:[]},envelope()),/Invalid/);
  assert.throws(()=>create({...config,actions:['issue','issue']},envelope()),/Duplicate/);
  assert.throws(()=>create({...config,publicKey:keys.privateKey},envelope()),/Invalid/);
});

test('legacy protocol, absent and invalid authority generations are rejected',async()=>{
  const f=fixture();
  const {authorityEpoch:_,...legacy}=d;
  for(const candidate of [legacy,{...d,format:'traksos-invoice-grant-approval-v1'},
    {...d,authorityEpoch:'0'},{...d,authorityEpoch:'01'},{...d,authorityEpoch:'9223372036854775808'}]){
    assert.equal(await create(config,envelope(candidate))(f.q,c),null);
  }
  assert.equal(f.calls.length,0);
});
