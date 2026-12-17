import {test} from 'node:test';
import assert from 'node:assert/strict';
import {galleryImagePath,galleryUploadAllowed,galleryScale} from '../src/shopGalleryPresentation.ts';
test('gallery paths encode identities and distinguish private images',()=>{
 assert.equal(galleryImagePath('a/b','x y'),'/api/shop/products/a%2Fb/gallery/x%20y');
 assert.equal(galleryImagePath('a','b',true),'/api/admin/shop/products/a/gallery/b');
});
test('upload needs explicit rights, source and supported angle',()=>{
 const image='data:image/png;base64,AAAA';
 assert.equal(galleryUploadAllowed(image,'connector','Снимок','Своё фото',true),true);
 assert.equal(galleryUploadAllowed(image,'connector','Снимок','Своё фото',false),false);
 assert.equal(galleryUploadAllowed(image,'unknown','Снимок','Своё фото',true),false);
 assert.equal(galleryUploadAllowed(image,'front',' ','Своё фото',true),false);
 assert.equal(galleryUploadAllowed('data:image/jpeg;base64,AAAA','front','Снимок','Своё фото',true),false);
});
test('phone image dimensions remain bounded without enlargement',()=>{
 assert.deepEqual(galleryScale(4000,3000),{width:1600,height:1200});
 assert.deepEqual(galleryScale(300,600),{width:300,height:600});
 assert.throws(()=>galleryScale(10000,10000));
 assert.throws(()=>galleryScale(0,100));
});
