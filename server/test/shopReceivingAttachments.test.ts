import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Router} from '../src/http/router.ts';
import {sealReceivingImage,openReceivingImage,decodeReceivingBase64,type ShopReceivingAttachments} from '../src/services/shopReceivingAttachments.ts';
import {registerShopReceivingAttachmentRoutes,RECEIVING_ATTACHMENT_UPLOAD,RECEIVING_ATTACHMENT_FILE} from '../src/http/shopReceivingAttachmentRoutes.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
// Synthetic bytes ONLY for envelope/base64 testing, not a valid image.
const bytes=Buffer.alloc(1200,12),key=Buffer.alloc(32,5);
const m={id:id(1),orderId:id(2),clientId:id(3),uploaderId:id(4),legalScope:'period-1',authorityRevision:'acl-1',
  requestId:id(5),kind:'photo' as const,mime:'image/jpeg' as const,sha256:createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,keyId:'test'};
test('encrypted evidence is bound to the exact order, actor and legal context',()=>{
  const sealed=sealReceivingImage(bytes,m,key);
  assert.deepEqual(openReceivingImage(m,sealed,key),bytes);
  assert.notDeepEqual(sealed.ciphertext,bytes);
  for(const delta of [{orderId:id(9)},{uploaderId:id(9)},{legalScope:'other'},{authorityRevision:'other'},{kind:'document' as const}])
    assert.throws(()=>openReceivingImage({...m,...delta},sealed,key));
  assert.throws(()=>openReceivingImage(m,sealed,Buffer.alloc(32,9)));
});
test('ciphertext mutation and wrong digest fail closed',()=>{
  const sealed=sealReceivingImage(bytes,m,key);
  const changed=Buffer.from(sealed.ciphertext);changed[0]^=1;
  assert.throws(()=>openReceivingImage(m,{...sealed,ciphertext:changed},key));
  assert.throws(()=>sealReceivingImage(bytes,{...m,sha256:'0'.repeat(64)},key));
});
test('only canonical bounded base64 accepted before mandatory image decode',()=>{
  assert.deepEqual(decodeReceivingBase64(bytes.toString('base64')),bytes);
  for(const value of ['abc','data:image/png;base64,abcd',bytes.toString('base64')+' ',Buffer.alloc(999).toString('base64'),Buffer.alloc(600001).toString('base64')])
    assert.throws(()=>decodeReceivingBase64(value));
});
test('file routes default off and require injected service',()=>{
  const r=new Router(),available=async()=>true;
  assert.equal(registerShopReceivingAttachmentRoutes(r,{enabled:true,available}),false);
  assert.equal(r.match('POST',RECEIVING_ATTACHMENT_FILE),null);
  const attachments={} as ShopReceivingAttachments;
  assert.equal(registerShopReceivingAttachmentRoutes(r,{enabled:true,available,attachments}),true);
  assert.equal(r.match('POST',RECEIVING_ATTACHMENT_UPLOAD)?.route.auth,true);
  assert.equal(r.match('POST',RECEIVING_ATTACHMENT_FILE)?.route.auth,true);
});
