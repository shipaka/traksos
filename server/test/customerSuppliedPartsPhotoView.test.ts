import assert from 'node:assert/strict';
import test from 'node:test';
import {jpegPayload,photoUploadPath,photoReadPath,buildPhotoAttempt,currentPhotoAttempt,canAttachPhoto,decodePhotoReceipt,attachPhotoReceipt} from '../../web/src/screens/customerSuppliedPartsPhotoView.ts';
import type {PartsView,PartRow} from '../../web/src/screens/customerSuppliedPartsView.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const image=Buffer.alloc(1024,5);image.set([255,216,255],0);
const url='data:image/jpeg;base64,'+image.toString('base64');
const row:PartRow={id:id(1),name:'Фильтр',article:null,quantity:1,condition:'new',photoIds:[id(2)]};
const view:PartsView={scopeEpoch:id(3),assignmentEpoch:null,revision:7,listRevision:7,items:[row],reviews:[],canReplace:true,canReview:false};

test('only canonical bounded JPEG data URL becomes upload payload',()=>{
  assert.equal(jpegPayload(url),image.toString('base64'));
  for(const s of ['https://example.com/image.jpg',url.replace('image/jpeg','image/png'),url+'\n','data:image/jpeg;base64,AAAA',
    'data:image/jpeg;base64,'+Buffer.alloc(700001,1).toString('base64')])assert.throws(()=>jpegPayload(s));
});
test('upload and read paths are scoped; unattached draft cannot be read',()=>{
  assert.equal(photoUploadPath(id(4)),'/api/orders/'+id(4)+'/customer-parts/photos');
  assert.equal(photoReadPath(id(4),view,id(2)),photoUploadPath(id(4))+'/'+id(3)+'/'+id(2));
  assert.throws(()=>photoReadPath(id(4),view,id(9)));
  assert.throws(()=>photoUploadPath('../other'));
});
test('manual retry is bound to original row, revision and scope',()=>{
  const attempt=buildPhotoAttempt(view,[row],row.id,id(5),url);
  assert.equal(attempt.command.requestId,id(5));
  assert.equal(attempt.command.scopeEpoch,view.scopeEpoch);
  assert.equal(attempt.command.jpegBase64,image.toString('base64'));
  assert.equal(currentPhotoAttempt(attempt,view,[row]),true);
  assert.equal(currentPhotoAttempt(attempt,{...view,revision:8},[row]),false);
  assert.equal(currentPhotoAttempt(attempt,{...view,scopeEpoch:id(9)},[row]),false);
  assert.equal(currentPhotoAttempt(attempt,view,[]),false);
  assert.equal(currentPhotoAttempt(attempt,{...view,canReplace:false},[row]),false);
});
test('forbid photo add for master, exhausted history, full row, duplicate row or invalid request',()=>{
  assert.equal(canAttachPhoto({...view,canReplace:false},[row],row.id),false);
  assert.equal(canAttachPhoto({...view,revision:500},[row],row.id),false);
  assert.equal(canAttachPhoto(view,[{...row,photoIds:[1,2,3,4,5].map(id)}],row.id),false);
  assert.equal(canAttachPhoto(view,[row,row],row.id),false);
  assert.throws(()=>buildPhotoAttempt(view,[row],row.id,'bad',url));
});
test('strict receipt does not accept a URL, extra fields or ambiguous duplicate flag',()=>{
  assert.deepEqual(decodePhotoReceipt({id:id(8),duplicate:true}),{id:id(8),duplicate:true});
  assert.equal(decodePhotoReceipt({id:'https://example.com/photo',duplicate:false}),null);
  assert.equal(decodePhotoReceipt({id:id(8),duplicate:false,orderId:id(4)}),null);
  assert.equal(decodePhotoReceipt({id:id(8),duplicate:1}),null);
});
test('attach receipt only to selected row without mutating or duplicating existing references',()=>{
  const other={...row,id:id(10)};
  const updated=attachPhotoReceipt([row,other],row.id,id(8));
  assert.deepEqual(updated[0].photoIds,[id(2),id(8)]);
  assert.deepEqual(updated[1],other);
  assert.deepEqual(row.photoIds,[id(2)]);
  assert.deepEqual(attachPhotoReceipt(updated,row.id,id(8)),updated);
  assert.throws(()=>attachPhotoReceipt([row],id(9),id(8)));
  assert.throws(()=>attachPhotoReceipt([{...row,photoIds:[1,2,3,4,5].map(id)}],row.id,id(8)));
});
