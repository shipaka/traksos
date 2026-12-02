import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminAuditPublicationTrust as create,adminAuditPublicationDigest as digest} from '../src/ops/adminAuditPublicationApproval.ts';
import {fixture} from './adminAuditPublicationFixture.ts';
test('exact signed evidence and independent scope/generation approval with earliest expiry',()=>{
  const f=fixture(),t=create(f.opts)!,i=f.input(),a=t.inspect(i,220);
  assert.ok(a);assert.equal(a.expectedGeneration,'42');assert.equal(a.nextGeneration,'43');
  assert.equal(a.expiresAtMs,270);assert.equal(a.evidenceDigest,digest(i.window,i.attestation));
});
test('tampering with evidence, scope, signature or generation fails',()=>{
  const f=fixture(),t=create(f.opts)!,i=f.input();
  for(const a of [{...i.approval,expectedGeneration:'43'},{...i.approval,ownerId:'other'},
    {...i.approval,signature:'0'.repeat(128)}, {...i.approval,evidenceDigest:'0'.repeat(64)}]){
    assert.equal(t.inspect({...i,approval:a},220),null);
  }
  assert.equal(t.inspect({...i,attestation:{...i.attestation,signature:'0'.repeat(128)}},220),null);
  const a=f.attest({coverage:'partial'});assert.equal(t.inspect({...i,attestation:a,approval:f.approve(a)},220),null);
});
test('strict window contract rejects extra data and changed threshold',()=>{
  const f=fixture(),t=create(f.opts)!,i=f.input();
  const changed=structuredClone(i.window);changed.policy.thresholds.role_change.critical=3;
  assert.equal(t.inspect({...i,window:changed},220),null);
  assert.equal(digest({...i.window,extra:'private'} as typeof i.window,i.attestation),null);
});
test('fresh approval and evidence required; signed stale/future approval denied',()=>{
  const f=fixture(),t=create(f.opts)!,i=f.input();
  for(const now of [204,209,270,285,NaN])assert.equal(t.inspect(i,now),null);
  for(const patch of [{expectedGeneration:'9223372036854775807'},{issuedAtMs:204},{expiresAtMs:400}]){
    assert.equal(t.inspect({...i,approval:f.approve(i.attestation,i.window,patch)},220),null);
  }
});
test('approval key must be independent and public Ed25519',()=>{
  const f=fixture();
  assert.equal(create({...f.opts,approvalKey:f.opts.evidenceKey}),null);
  assert.equal(create({...f.opts,approvalKeyId:f.opts.keyId}),null);
  assert.equal(create({...f.opts,approvalKey:f.approver.privateKey}),null);
});
