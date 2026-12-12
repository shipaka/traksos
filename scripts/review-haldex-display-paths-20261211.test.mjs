import assert from 'node:assert/strict';
import test from 'node:test';
import {reviewHaldex,exactKey,summarize} from './review-haldex-display-paths-20261211.mjs';
const index=reviewHaldex(), summary=summarize(index);
test('static lookup keys, direct rows and aliases are not interchangeable counts',()=>{
  assert.equal(index.rows.length,157);
  assert.deepEqual(Object.values(summary).map(r=>r.direct),[73,4,31,5]);
  assert.equal(summary.diag4.aliases,44);
  assert.equal(new Set(index.rows.map(r=>r.edition+'|'+r.code)).size,157);
});
test('similar display text cannot select a generation or move a locator',()=>{
  assert.ok(exactKey(index,'gen3','External TPMS').locator.endsWith('#page=111'));
  assert.ok(exactKey(index,'diag4','External TPMS').locator.endsWith('#page=41'));
  assert.equal(exactKey(index,'gen1','External TPMS'),null);
  assert.equal(exactKey(index,undefined,'External TPMS'),null);
  assert.equal(exactKey(index,'diag4','01'),null);
});
test('DIAG++ alternate strings refer to the same row, not independent faults',()=>{
  const k=exactKey(index,'diag4','0x01');
  assert.ok(k.locator.endsWith('#page=29'));
  const names=index.rows.filter(r=>r.scope==='diag4'&&r.aliasOf===k.code);
  assert.equal(names.length,2);
  assert.ok(names.every(n=>n.locator===k.locator));
  assert.equal(exactKey(index,'gen3','0x01'),null);
});
test('TPMS 2.0 examples stay partial and have no assigned trailer model',()=>{
  assert.equal(summary.tpms2.partial,5);assert.equal(exactKey(index,'tpms2','81F5FF').target,null);
  assert.ok(exactKey(index,'tpms2','81F5FF').locator.endsWith('#page=79'));
  assert.ok(exactKey(index,'tpms2','F002').locator.endsWith('#page=55'));
  assert.ok(index.rows.every(r=>r.readoutOnly&&!r.publishable&&!r.hardwareVerified));
  assert.equal(index.publishable,false);
});
test('exact underlying edition and variant must be explicit',()=>{
  assert.equal(exactKey(index,'diag4','F002'),null);
  assert.equal(exactKey(index,'gen3','ECU shutdown FET').target,'haldex-eb3');
  assert.match(exactKey(index,'gen1','PWR LO VOLT').sourceStatus,/exact page not mapped/);
});
