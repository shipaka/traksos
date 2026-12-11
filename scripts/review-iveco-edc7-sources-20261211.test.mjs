import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewIvecoEdc7,exactLookup,summarize} from './review-iveco-edc7-sources-20261211.mjs';
const index=reviewIvecoEdc7();
test('same code, description, source and exact page across both archives and Mini',()=>{
  assert.equal(index.r3.length,60);assert.equal(index.r4.length,288);
  assert.equal(Object.keys(summarize(index.r3).groups).length,8);
  assert.equal(Object.keys(summarize(index.r4).groups).length,32);
  assert.equal(new Set([...index.r3,...index.r4].map(r=>[r.ecu,r.namespace,r.code].join('|'))).size,348);
  assert.deepEqual([38,39,40].map(page=>index.r3.filter(r=>r.page===page).length),[27,21,12]);
  assert.deepEqual([6,7,8].map(page=>index.r4.filter(r=>r.page===page).length),[133,134,21]);
});
test('reject family guessing, clipped suffixes and namespace crossover',()=>{
  assert.ok(exactLookup(index,'r3','1.1'));assert.ok(exactLookup(index,'r4','HEX 10011 FMI 02'));
  for(const [family,code] of [['auto','1.1'],['r4','1.1'],['r3','HEX 10011 FMI 02'],['r4','HEX 10011'],['r4','SPN 10011 FMI 02'],['r4','HEX 10011 FMI 2']])assert.equal(exactLookup(index,family,code),null);
});
test('keep archive spelling for irregular R4 prefixes',()=>{
  for(const prefix of ['20028','20092']){
    const item=index.r4.find(r=>r.code.startsWith('HEX '+prefix+' '));
    assert.ok(item);assert.equal(exactLookup(index,'r4',item.code),item);
  }
});
test('detail pointer is not a copied technical measurement or a published card',()=>{
  const a=index.r3.find(r=>r.code==='2.1');
  assert.ok(a.source.endsWith('#page=38'));assert.ok(a.miniDetailPointer.endsWith('#page=18'));
  assert.equal(index.r3.filter(r=>r.miniDetailPointer).length,13);
  assert.equal(index.r4.filter(r=>r.miniDetailPointer).length,0);
  assert.deepEqual(a.missingBilingual,['location','measurements','wiring','illustrations']);
  assert.ok([...index.r3,...index.r4].every(r=>!r.publishable&&!r.vehicleFitmentVerified&&r.missingBilingual.includes('measurements')));
});
test('288 links are a single existing functional illustration, not circuit diagrams',()=>{
  assert.equal(index.r3.filter(r=>r.existingIllustration).length,0);
  assert.deepEqual([...new Set(index.r4.map(r=>r.existingIllustration))],['illustrations/iveco-edc7uc31.svg']);
  assert.ok(index.r4.every(r=>r.model===null));assert.equal(index.publishable,false);
});
