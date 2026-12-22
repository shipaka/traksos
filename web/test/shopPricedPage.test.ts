import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pricedPage} from '../src/shopPricedPage.ts';
const own={id:'own',price:100,inStock:true}, supplier={id:'part',price:200};
const rows=[own,supplier,{id:'zero',price:0},{id:'invalid',price:NaN}];
test('local stock and unpriced rows never trigger external requests',()=>{
  const page=pricedPage(rows,true);
  assert.equal(page.ids,'part');
  assert.deepEqual(page.visible,[own]);
  assert.equal(page.pending,true);
  assert.deepEqual(pricedPage(rows,false).visible,[own,supplier]);
});
test('hide absent, stale, unavailable and ambiguous offers',()=>{
  for(const stock of ['unavailable','unknown','']){
    const result=pricedPage(rows,true,[{id:'other',stock:'available'},{id:'part',stock}]);
    assert.deepEqual(result.visible,[own]);
    assert.equal(result.uncertain,stock==='unknown');
  }
  assert.deepEqual(pricedPage(rows,true,[]).visible,[own]);
  assert.deepEqual(pricedPage(rows,true,[{id:'part',stock:'available'}]).visible,[own,supplier]);
});
test('never request more than one page',()=>{
  assert.equal(pricedPage(Array.from({length:50},(_,i)=>({id:String(i),price:5})),true).ids.split(',').length,24);
});
