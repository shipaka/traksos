import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveReturnKey,readArchiveReturn,archiveReturnY} from '../../web/src/screens/clientArchiveReturn20261211.ts';
const entry={account:'owner',href:'#/order/123',top:140,y:900};
test('archive return is scoped to the history entry and current account',()=>{
  const state={[archiveReturnKey]:entry,unrelated:true};
  assert.deepEqual(readArchiveReturn(state,'owner'),entry);
  assert.equal(readArchiveReturn(state,'driver'),null);
  assert.equal(readArchiveReturn(state,'guest'),null);
  assert.equal(readArchiveReturn(null,'owner'),null);
  for(const invalid of [{...entry,href:'#/admin'},{...entry,y:-1},{...entry,top:Infinity}]){
    assert.equal(readArchiveReturn({[archiveReturnKey]:invalid},'owner'),null);
  }
  assert.deepEqual(readArchiveReturn({[archiveReturnKey]:{...entry,href:'#/booking/123'}},'owner'),{...entry,href:'#/booking/123'});
});
test('archive return preserves relative anchor after a changed list and falls back to scroll position',()=>{
  assert.equal(archiveReturnY(entry,0,1240),1100);
  assert.equal(archiveReturnY(entry,300,840),1000);
  assert.equal(archiveReturnY(entry,0,null),900);
  assert.equal(archiveReturnY(entry,0,10),0);
});

test('reload metadata may contain a scroll position without a visible order link',()=>{
  const saved={...entry,href:null,top:0};
  assert.deepEqual(readArchiveReturn({[archiveReturnKey]:saved},'owner'),saved);
  assert.equal(archiveReturnY(saved,0,null),900);
});
