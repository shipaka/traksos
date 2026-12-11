import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wholeExtraDraft,validWholeExtra,tariffHint,extraErrorTab} from '../../web/src/screens/performerPriceDraft20261211.ts';
test('malformed numeric drafts remain visible and cannot become valid by dropping punctuation',()=>{
  for(const raw of ['2,5','-10','+10','2.5','1e2','10 ',' 10','10x','99999999999999999999']){
    const draft=wholeExtraDraft(raw);
    assert.equal(draft,raw);
    assert.equal(validWholeExtra(draft,0,100),false);
  }
  assert.equal(wholeExtraDraft(''), '');
  assert.equal(wholeExtraDraft('0'),0);
  assert.equal(wholeExtraDraft('100'),100);
  assert.equal(validWholeExtra(100,0,100),true);
  assert.equal(validWholeExtra(101,0,100),false);
  assert.equal(validWholeExtra(1000000,0,1000000),true);
  assert.equal(validWholeExtra(1000001,0,1000000),false);
  assert.equal(validWholeExtra(1.5,0,100),false);
  assert.equal(validWholeExtra(null,0,100),false);
});
test('missing or malformed selected tariff never reaches numeric rendering',()=>{
  for(const raw of [null,{}, {tiers:{}}, {tiers:{eco:null}}, {tiers:{eco:{callOut:100}}}, {tiers:{eco:{callOut:'100',hour:200}}}, {tiers:{eco:{callOut:-1,hour:200}}}, {tiers:{eco:{callOut:Infinity,hour:200}}}]){
    assert.equal(tariffHint(raw,'eco'),null);
  }
  assert.deepEqual(tariffHint({tiers:{eco:{callOut:150000,hour:200000}}},'eco'),{callOut:150000,hour:200000});
  assert.equal(tariffHint({tiers:{eco:{callOut:150000,hour:200000}}},'pro'),null);
});
test('cross-tab error points to the actual field group',()=>{
  for(const key of ['weekendPct','nightPct','holidayPct','waitRate'])assert.equal(extraErrorTab(key),'prices');
  assert.equal(extraErrorTab('maxMass'),'take');
});
