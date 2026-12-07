import assert from 'node:assert/strict';
import test from 'node:test';
import {decodePartsView,decodePartsReceipt,buildReplace,buildReview} from '../../web/src/screens/customerSuppliedPartsView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const part={id:id(1),name:'Фильтр',article:null,quantity:1,condition:'unknown',photoIds:[]};
const base={scopeEpoch:id(2),assignmentEpoch:null,revision:1,listRevision:1,items:[part],reviews:[],canReplace:true,canReview:false};
test('decode valid list and deny unknown keys, money and duplicates',()=>{
  assert.equal(decodePartsView(base)?.items[0].name,'Фильтр');
  for(const raw of [{...base,actorId:id(9)},{...base,items:[{...part,price:0}]},{...base,items:[part,part]},
    {...base,items:[{...part,photoIds:['https://example.com']}]}])assert.equal(decodePartsView(raw),null);
});
test('deny contradictory permissions and revision/review states',()=>{
  const r={partId:part.id,decision:'compatible',note:null,atMs:10};
  for(const raw of [{...base,canReview:true},{...base,assignmentEpoch:id(3)},{...base,listRevision:0},
    {...base,reviews:[r]},{...base,revision:2,reviews:[{...r,partId:id(9)}]},
    {...base,revision:2,reviews:[r,r]}])assert.equal(decodePartsView(raw),null);
});
test('client command binds exact scope and revision, excludes invalid items',()=>{
  const v=decodePartsView(base)!;
  assert.deepEqual(buildReplace(v,id(4),[part]),{action:'replace',scopeEpoch:id(2),requestId:id(4),expectedRevision:1,items:[part]});
  assert.throws(()=>buildReplace(v,id(4),[{...part,quantity:0}]));
  assert.throws(()=>buildReplace(v,id(4),[part,part]));
  assert.throws(()=>buildReview(v,id(4),part.id,'compatible',null));
});
test('master command binds exact assignment epoch and existing part',()=>{
  const v=decodePartsView({...base,canReplace:false,canReview:true,assignmentEpoch:id(3)})!;
  assert.equal(buildReview(v,id(4),part.id,'inspection_required',null).assignmentEpoch,id(3));
  assert.throws(()=>buildReview(v,id(4),id(99),'compatible',null));
  assert.throws(()=>buildReplace(v,id(4),[part]));
  assert.throws(()=>buildReview({...v,revision:500},id(4),part.id,'compatible',null));
});
test('historical receipt is exact and not a current view',()=>{
  assert.equal(decodePartsReceipt({recordedRevision:2,duplicate:true},1),true);
  assert.equal(decodePartsReceipt({recordedRevision:3,duplicate:false},1),false);
  assert.equal(decodePartsReceipt({recordedRevision:2,duplicate:false,items:[]},1),false);
});
