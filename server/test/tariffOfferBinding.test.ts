import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {offerDocumentBinding,compareOfferBinding,decodeOfferBindings} from '../src/domain/tariffOfferBinding.ts';
import {verifyTariffReference} from '../src/domain/signedTariffReference.ts';
import {STRUCTURED_TARIFF_EDITION} from '../src/domain/structuredTariffAudit.ts';

const row={id:'offer-1',audience:'client',version:'1.0',effective_at:'2026-12-01T00:00:00.000Z',
  published_at:'2026-11-30T00:00:00.000Z',body:'Exact published terms',url:null,summary:null};
const now=new Date('2026-12-01T10:00:00.000Z');
const binding=offerDocumentBinding(row)!;
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
function verified(p:unknown){
  const payload=JSON.stringify(p),bytes=Buffer.from(payload);
  return verifyTariffReference({payload,signature:sign(null,bytes,privateKey).toString('base64')},
    {scope:'fixture',keyId:'fixture',publicKey,pinnedSha256:createHash('sha256').update(bytes).digest('hex')},now);
}
const base={scope:'fixture',keyId:'fixture',approvalRef:'fixture-1',
  approvedAt:'2026-11-30T00:00:00.000Z',effectiveAt:'2026-12-01T00:00:00.000Z',
  expiresAt:'2026-12-02T00:00:00.000Z',rulesSchema:STRUCTURED_TARIFF_EDITION,values:{'client.feePct':5}};
test('exact offer binding detects same-version content or metadata substitution',()=>{
  assert.equal(compareOfferBinding('client',row,binding).status,'matching_stored_record');
  for(const changed of [{...row,id:'offer-2'},{...row,body:row.body+' '},{...row,summary:'changed'},{...row,url:'https://example.test/terms'},{...row,version:'1.1'}]){
    assert.equal(compareOfferBinding('client',changed,binding).status,'different');
  }
});
test('missing, draft, unbound and external documents are distinguished',()=>{
  assert.equal(compareOfferBinding('client',null,binding).status,'current_missing');
  assert.equal(compareOfferBinding('client',row,undefined).status,'reference_unbound');
  const draft={...row,version:'draft'};
  assert.equal(compareOfferBinding('client',draft,offerDocumentBinding(draft)!).status,'current_draft');
  const external={...row,url:'https://example.test/terms'};
  assert.equal(compareOfferBinding('client',external,offerDocumentBinding(external)!).externalContent,'not_checked');
  assert.equal(compareOfferBinding('client',{...row,body:null},binding).status,'current_unverifiable');
});
test('signed v2 binds document identity while v1 remains explicitly unbound',()=>{
  const v2=verified({...base,schema:'traksos-signed-tariff-reference-v2',offerBindings:[binding]});
  assert.equal(v2.status,'verified');
  if(v2.status==='verified')assert.deepEqual(v2.offerBindings,[binding]);
  const v1=verified({...base,schema:'traksos-signed-tariff-reference-v1'});
  assert.equal(v1.status,'verified');
  if(v1.status==='verified')assert.equal(v1.offerBindings,null);
});
test('duplicate audiences, malformed digests and missing v2 binding are refused',()=>{
  assert.equal(decodeOfferBindings([binding,binding]),null);
  for(const offerBindings of [[],[binding,binding],[{...binding,documentSha256:'bad'}]]){
    assert.equal(verified({...base,schema:'traksos-signed-tariff-reference-v2',offerBindings}).status,'invalid_reference');
  }
  assert.equal(verified({...base,schema:'traksos-signed-tariff-reference-v2'}).status,'invalid_reference');
});
