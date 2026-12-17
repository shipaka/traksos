import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buyerPhotoUploadPath,buyerPhotoAllowed,buyerPhotoReviewAllowed} from '../src/shopBuyerPhotoPresentation.ts';
const consent={version:'buyer-photo-v1',text:'Добровольное согласие',rewardEnabled:false};
const image='data:image/png;base64,AAAA';
test('order and product are separately encoded',()=>{
 assert.equal(buyerPhotoUploadPath('a/b','x y'),'/api/shop/orders/a%2Fb/products/x%20y/photo-submissions');
});
test('upload requires current consent and every voluntary confirmation',()=>{
 assert.equal(buyerPhotoAllowed(consent,image,'connector',[true,true,true],2),true);
 assert.equal(buyerPhotoAllowed(null,image,'connector',[true,true,true],0),false);
 assert.equal(buyerPhotoAllowed({...consent,version:'old'},image,'connector',[true,true,true],0),false);
 assert.equal(buyerPhotoAllowed({...consent,rewardEnabled:true},image,'connector',[true,true,true],0),false);
 assert.equal(buyerPhotoAllowed(consent,image,'connector',[true,false,true],0),false);
 assert.equal(buyerPhotoAllowed(consent,image,'connector',[true,true,true],3),false);
 assert.equal(buyerPhotoAllowed(consent,image,'other-type',[true,true,true],0),false);
});
test('publication requires loaded preview and three checks; rejection requires reason',()=>{
 assert.equal(buyerPhotoReviewAllowed('accepted','Сверено',true,[true,true,true]),true);
 assert.equal(buyerPhotoReviewAllowed('accepted','Сверено',false,[true,true,true]),false);
 assert.equal(buyerPhotoReviewAllowed('accepted','Сверено',true,[true,true,false]),false);
 assert.equal(buyerPhotoReviewAllowed('rejected','Не соответствует',false,[false,false,false]),true);
 assert.equal(buyerPhotoReviewAllowed('rejected',' ',true,[true,true,true]),false);
});
