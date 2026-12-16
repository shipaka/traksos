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
test('unknown order states cannot confirm a retry even with a newer retry event',()=>{
  for(const status of ['invalid',' searching','SEARCHING','completed\n','',null,42])
    assert.equal(retryReadback({...same,status},id,0),'uncertain');
  for(const status of ['searching','accepted','en_route','arrived','working','awaiting_confirmation','completed','cancelled','awaiting_owner','scheduled','no_performer'])
    assert.equal(retryReadback({...same,status},id,0),'retried');
});
test('invalid event count baselines cannot prove a new retry',()=>{
  for(const before of [-1,0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'0']){
    assert.equal(retryReadback(same,id,before),'uncertain');
    assert.equal(retryReadback({...same,status:'working'},id,before),'changed');
  }
});
