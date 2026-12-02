import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseArgs,readOnlyDsn,verifyBlob,packageNames } from '../src/ops/checkSitrakCombinedCandidates.ts';

test('requires explicit mode and two different directories',()=>{
  assert.equal(parseArgs(['--offline','a','b']).mode,'--offline');
  assert.equal(parseArgs(['--postgres-read-only','a','b']).mode,'--postgres-read-only');
  for(const args of [[],['a','b'],['--apply','a','b'],['--offline','a','./a'],['--offline','a','b','--apply'],['--offline','--apply','b']]){
    assert.throws(()=>parseArgs(args));
  }
});
test('never falls back to application DATABASE_URL or local defaults',()=>{
  assert.throws(()=>readOnlyDsn({DATABASE_URL:'postgres://writer@localhost/app'}),/Explicit/);
  const dsn='postgresql://reader@localhost/catalogue';
  assert.equal(readOnlyDsn({SITRAK_PREFLIGHT_READONLY_DATABASE_URL:dsn}),dsn);
});
test('rejects malformed, implicit and non-PG connection strings',()=>{
  for(const value of ['not-url','file:///tmp/test','postgres://localhost/catalogue','postgres://reader@localhost/','postgres://reader@localhost/catalogue#x']){
    assert.throws(()=>readOnlyDsn({SITRAK_PREFLIGHT_READONLY_DATABASE_URL:value}),/Invalid/);
  }
});
test('Git blob hash commits exact bytes including newline',()=>{
  const data=Buffer.from('abc\n');
  const sha=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
  assert.doesNotThrow(()=>verifyBlob(data,sha));
  assert.throws(()=>verifyBlob(Buffer.from('abc'),sha),/Pinned input mismatch/);
});
test('edition contains exactly four baseline and three additional packages',()=>{
  assert.deepEqual(packageNames('baseline'),['part-01.json','part-02.json','part-03.json','part-04.json']);
  assert.deepEqual(packageNames('additional'),['part-01.json','part-02.json','part-03.json']);
});
