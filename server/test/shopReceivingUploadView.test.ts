import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validPreparedJpeg,buildUpload,readUploadAck,confirmUploadChoice} from '../../web/src/screens/shopReceivingUploadView.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={orderId:id(1),legalScope:'legal-1',authorityRevision:'acl-1',version:2};
// Synthetic bytes exercise envelope validation only, not image decoding.
const jpeg=(size:number)=>{const bytes=Buffer.alloc(size,12);bytes[0]=255;bytes[1]=216;bytes[2]=255;return 'data:image/jpeg;base64,'+bytes.toString('base64');};
test('client JPEG envelope requires exact MIME, canonical base64 and byte limits',()=>{
  assert.ok(validPreparedJpeg(jpeg(1000)));
  assert.ok(validPreparedJpeg(jpeg(600000)));
  for(const x of [jpeg(999),jpeg(600001),jpeg(1200).replace('jpeg','png'),jpeg(1200)+' ',jpeg(1200).replace('/9j/','AAAA')])
    assert.equal(validPreparedJpeg(x),null);
  const good=jpeg(1000);
  assert.equal(validPreparedJpeg(good.slice(0,-3)+'B=='),null);
});
test('upload command carries exact order and authority version and only prepared bytes',()=>{
  const cmd=buildUpload(scope,id(2),'document',jpeg(1200))!;
  assert.ok(cmd);assert.deepEqual(cmd,{...scope,requestId:id(2),kind:'document',mime:'image/jpeg',dataBase64:jpeg(1200).split(',')[1]});
  assert.equal(buildUpload({...scope,version:200},id(2),'photo',jpeg(1200)),null);
});
test('ack requires exact request/scope and fresh matching choice',()=>{
  const cmd=buildUpload(scope,id(2),'photo',jpeg(1200))!;
  const ack={...scope,requestId:id(2),referenceId:id(3),kind:'photo',duplicate:false};
  const verified=readUploadAck(ack,cmd)!;
  assert.ok(verified);
  for(const patch of [{requestId:id(9)},{orderId:id(9)},{authorityRevision:'other'},{version:3},{kind:'document'},{extra:true}])
    assert.equal(readUploadAck({...ack,...patch},cmd),null);
  assert.equal(confirmUploadChoice([{referenceId:id(3),kind:'photo',label:'Фото №1'}],verified),true);
  assert.equal(confirmUploadChoice([{referenceId:id(3),kind:'document',label:'Скан №1'}],verified),false);
  assert.equal(confirmUploadChoice([],verified),false);
});
