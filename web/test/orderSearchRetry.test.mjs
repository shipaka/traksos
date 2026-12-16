import test from 'node:test';
import assert from 'node:assert/strict';
import {retryEventCount,retryReadback} from '../src/screens/orderSearchRetry.ts';
const id='one';
const same={id,you:'client',status:'no_performer',events:[{type:'retry'}]};
test('same final status can still confirm a new retry event',()=>{
  assert.equal(retryReadback(same,id,0),'retried');
  assert.equal(retryReadback(same,id,1),'uncertain');
  assert.equal(retryReadback(same,id,null),'uncertain');
});
test('unrelated, non-client, malformed or stale reads never confirm the action',()=>{
  for(const sample of [null,{...same,id:'another'},{...same,you:'admin'},{...same,events:[null]},{}])
    assert.equal(retryReadback(sample,id,0),'uncertain');
  assert.equal(retryReadback({...same,status:'working',events:[]},id,0),'changed');
  assert.equal(retryEventCount([{type:'cancelled'},{type:'retry'}]),1);
});
