import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {counterpartyKeyFingerprint} from '../src/services/counterpartyCurrentAuthority.ts';
import {createPgInvoiceApprovalAuthority as create,type InvoiceApprovalAuthorityPolicy} from '../src/services/counterpartyInvoiceApprovalAuthority.ts';
import type {SignedInvoiceGrantDecision} from '../src/services/counterpartyInvoiceGrantApproval.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const key=generateKeyPairSync('ed25519').publicKey,evidence=generateKeyPairSync('ed25519').publicKey;
const p:InvoiceApprovalAuthorityPolicy={enabled:true,deployment:'pilot',approvalPublicKey:key,evidencePublicKeys:[evidence]};
const d:SignedInvoiceGrantDecision={format:'traksos-invoice-grant-approval-v2',deployment:'pilot',
  authorityId:'owner',keyFingerprint:counterpartyKeyFingerprint(key),authorityEpoch:'7',
  approvalId:id(1),scopeId:id(2),action:'issue',commandDigest:'a'.repeat(64),
  issuedAt:'2026-12-02T10:00:00.000Z',expiresAt:'2026-12-02T10:00:30.000Z'};
const good={deployment:d.deployment,authorityId:d.authorityId,keyFingerprint:d.keyFingerprint,
  scopeId:d.scopeId,action:d.action,epoch:d.authorityEpoch};
function fixture(row:unknown=good){
  const calls:{sql:string;params:unknown[]}[]=[];
  return {calls,q:{one:async(sql:string,params:unknown[])=>{calls.push({sql,params});return row;}} as Queryable};
}
test('exact scoped authority locks policy and checks both decision window and DB clock',async()=>{
  const f=fixture();assert.equal(await create(p)(f.q,d),true);
  const q=f.calls[0]!;
  assert.deepEqual(q.params,[d.deployment,d.scopeId,d.action,d.authorityId,d.keyFingerprint,d.authorityEpoch,d.issuedAt,d.expiresAt]);
  assert.match(q.sql,/from traksos_finance_guard\.lock_invoice_approval_authority\(/);
  assert.doesNotMatch(q.sql,/from counterparty_grant_approval_authorities/);
  assert.doesNotMatch(q.sql,/update\s+counterparty_/i);
});
test('revoked, missing, or rotated policy never accepts older signed generation',async()=>{
  for(const row of [null,{...good,epoch:'8'},{...good,keyFingerprint:'b'.repeat(64)},
    {...good,scopeId:id(3)},{...good,authorityId:'other'},{...good,action:'revoke'}]){
    assert.equal(await create(p)(fixture(row).q,d),false);
  }
});
test('disabled and malformed or foreign decision fail before SQL',async()=>{
  const f=fixture(),run=create(p);
  assert.equal(await create(undefined)(f.q,d),false);
  for(const x of [{...d,authorityEpoch:'0'},{...d,authorityEpoch:'9223372036854775808'},
    {...d,deployment:'other'},{...d,keyFingerprint:'b'.repeat(64)},{...d,scopeId:'bad'}]){
    assert.equal(await run(f.q,x),false);
  }
  assert.equal(f.calls.length,0);
});
test('approval key cannot be reused as evidence key, empty inventory rejected',()=>{
  assert.throws(()=>create({...p,evidencePublicKeys:[key,evidence]}),/separate/);
  assert.throws(()=>create({...p,evidencePublicKeys:[]}),/Invalid/);
});
test('policy DB error propagates so consumption and grant transaction can roll back',async()=>{
  const q={one:async()=>{throw Error('DB unavailable');}} as Queryable;
  await assert.rejects(create(p)(q,d),/DB unavailable/);
});

test('invalid or oversized authority decision windows never call privileged function',async()=>{
  const f=fixture(),run=create(p);
  for(const x of [{...d,issuedAt:'bad'},{...d,expiresAt:d.issuedAt},
    {...d,expiresAt:'2026-12-02T10:01:00.001Z'},
    {...d,issuedAt:'2026-02-30T00:00:00.000Z'}]){
    assert.equal(await run(f.q,x),false);
  }
  assert.equal(f.calls.length,0);
});
