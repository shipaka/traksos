import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readPreference,readSave,readChoices,readBrowse,moveBrand} from '../../web/src/screens/shopBrandPreferenceView.ts';
const id='10000000-0000-4000-8000-000000000101';
test('exact personal preference and replay acknowledgements',()=>{
  const p={category:'brakes',version:1,brands:['A','B']};
  const cmd={category:'brakes',expectedVersion:0,requestId:id,brands:['A','B']};
  assert.deepEqual(readPreference(p,'brakes'),p);
  assert.equal(readPreference(p,'engine'),null);
  assert.equal(readPreference({...p,brands:['A','A']},'brakes'),null);
  assert.equal(readPreference({...p,version:0},'brakes'),null);
  assert.deepEqual(readSave({applied:p,current:{...p,version:2,brands:[]}},cmd),{...p,version:2,brands:[]});
  assert.equal(readSave({applied:{...p,brands:['B','A']},current:p},cmd),null);
  assert.equal(readSave({applied:p,current:{...p,brands:[]}},cmd),null);
});
test('manufacturer choices are bound to the exact page and category',()=>{
  const v={category:'brakes',page:0,labels:['A'],nextPage:1,capped:false};
  assert.deepEqual(readChoices(v,'brakes',0),{labels:['A'],nextPage:1,capped:false});
  assert.equal(readChoices(v,'brakes',1),null);
  assert.equal(readChoices({...v,nextPage:2},'brakes',0),null);
  assert.equal(readChoices({...v,labels:['A','A']},'brakes',0),null);
});
test('preferred pages reject stale versions, mixed category and fake reference prices',()=>{
  const cmd={category:'brakes',preferenceVersion:1,productPage:0,referencePage:0};
  const item={id,category:'brakes',brand:'A',article:'123',name:'Brake'};
  const v={category:'brakes',preferenceVersion:1,products:{items:[],total:0,page:0,limit:24},references:{enabled:true,items:[item],total:1,page:0,limit:24}};
  assert.ok(readBrowse(v,cmd));
  assert.equal(readBrowse({...v,preferenceVersion:2},cmd),null);
  assert.equal(readBrowse({...v,references:{...v.references,items:[{...item,price:100}]}},cmd),null);
  assert.equal(readBrowse({...v,references:{...v.references,items:[{...item,category:'engine'}]}},cmd),null);
  assert.equal(readBrowse({...v,references:{...v.references,total:2}},cmd),null);
});
test('ordered preference moves without mutating the original list',()=>{
  const input=['A','B','C'];
  assert.deepEqual(moveBrand(input,1,-1),['B','A','C']);
  assert.deepEqual(moveBrand(input,2,1),input);
  assert.deepEqual(input,['A','B','C']);
});
