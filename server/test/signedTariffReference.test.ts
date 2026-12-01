import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {verifyTariffReference,type TariffReferenceTrust} from '../src/domain/signedTariffReference.ts';
import {STRUCTURED_TARIFF_EDITION,projectTariffRules,compareTariffCandidate} from '../src/domain/structuredTariffAudit.ts';
import {defaultSettings} from '../src/domain/defaults.ts';

const now=new Date('2026-12-01T10:00:00.000Z');
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const fixture=()=>({
  schema:'traksos-signed-tariff-reference-v1',scope:'test-only',keyId:'fixture-key',
  approvalRef:'fixture-1',approvedAt:'2026-11-30T00:00:00.000Z',
  effectiveAt:'2026-12-01T00:00:00.000Z',expiresAt:'2026-12-02T00:00:00.000Z',
  rulesSchema:STRUCTURED_TARIFF_EDITION,values:projectTariffRules(defaultSettings),
});
function signed(p:unknown){
  const payload=JSON.stringify(p),bytes=Buffer.from(payload);
  const envelope={payload,signature:sign(null,bytes,privateKey).toString('base64')};
  const trust:TariffReferenceTrust={scope:'test-only',keyId:'fixture-key',publicKey,
    pinnedSha256:createHash('sha256').update(bytes).digest('hex')};
  return {envelope,trust};
}
test('pinned signed tariff reference supplies comparison but changes no settings',()=>{
  const {envelope,trust}=signed(fixture());
  const r=verifyTariffReference(envelope,trust,now);
  assert.equal(r.status,'verified');
  if(r.status!=='verified')throw Error('fixture not verified');
  const cfg=structuredClone(defaultSettings);cfg.fees.clientFeePct=4;
  assert.equal(compareTariffCandidate(cfg,r.reference,now).status,'different');
  assert.equal(cfg.fees.clientFeePct,4);
});
test('tampering, untrusted key and independent digest mismatch fail closed',()=>{
  const {envelope,trust}=signed(fixture());
  assert.equal(verifyTariffReference({...envelope,payload:envelope.payload+' '},trust,now).status,'digest_mismatch');
  const other=generateKeyPairSync('ed25519');
  assert.equal(verifyTariffReference(envelope,{...trust,publicKey:other.publicKey},now).status,'signature_invalid');
  assert.equal(verifyTariffReference(envelope,{...trust,pinnedSha256:'0'.repeat(64)},now).status,'digest_mismatch');
  assert.equal(verifyTariffReference(envelope,null,now).status,'unconfigured');
});
test('scope, key identity and effective interval are enforced',()=>{
  const {envelope,trust}=signed(fixture());
  assert.equal(verifyTariffReference(envelope,{...trust,scope:'production'},now).status,'invalid_reference');
  assert.equal(verifyTariffReference(envelope,{...trust,keyId:'other'},now).status,'invalid_reference');
  for(const t of ['2026-11-30T23:59:59.999Z','2026-12-02T00:00:00.000Z']){
    assert.equal(verifyTariffReference(envelope,trust,new Date(t)).status,'outside_validity');
  }
});
test('unknown or invalid rules fail even with a valid signature',()=>{
  for(const values of [{'not-a-rule':1},{'client.feePct':101},{}]){
    const {envelope,trust}=signed({...fixture(),values});
    assert.equal(verifyTariffReference(envelope,trust,now).status,'invalid_reference');
  }
});
test('a valid partial reference is still incomplete, not full tariff approval',()=>{
  const {envelope,trust}=signed({...fixture(),values:{'client.feePct':5}});
  const r=verifyTariffReference(envelope,trust,now);
  assert.equal(r.status,'verified');
  if(r.status!=='verified')throw Error('fixture not verified');
  assert.equal(compareTariffCandidate(defaultSettings,r.reference,now).status,'incomplete');
});
