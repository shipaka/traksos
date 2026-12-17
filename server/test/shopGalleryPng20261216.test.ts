import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {normalizeGalleryPng} from '../src/domain/shopGalleryPng.ts';

function chunk(type:string,data:Buffer){
 const out=Buffer.alloc(data.length+12);
 out.writeUInt32BE(data.length);out.write(type,4);data.copy(out,8);
 let crc=0xffffffff;
 for(const n of out.subarray(4,out.length-4)){
  crc^=n;
  for(let k=0;k<8;k++)crc=(crc&1)?(0xedb88320^(crc>>>1)):(crc>>>1);
 }
 out.writeUInt32BE((crc^0xffffffff)>>>0,out.length-4);
 return out;
}
function png(width=1,filter=0){
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
  chunk('tEXt',Buffer.from('Comment\0private metadata')),chunk('IDAT',deflateSync(Buffer.from([filter,255,0,0,255]))),chunk('IEND',Buffer.alloc(0))]);
}
const url=(b:Buffer)=>'data:image/png;base64,'+b.toString('base64');
test('canonical gallery PNG strips metadata, checks dimensions and is stable',()=>{
 const image=normalizeGalleryPng(url(png()));
 assert.equal(image.width,1);assert.equal(image.height,1);
 assert.equal(image.body.includes(Buffer.from('private metadata')),false);
 assert.deepEqual(normalizeGalleryPng(url(image.body)).body,image.body);
});
test('invalid images, corrupt chunks, invalid scanlines and oversize dimensions are refused',()=>{
 const corrupt=png();corrupt[25]^=1;
 for(const image of [corrupt,png(1601),png(2),png(1,5),Buffer.concat([png(),Buffer.from('trailing')])]){
  assert.throws(()=>normalizeGalleryPng(url(image)));
 }
 assert.throws(()=>normalizeGalleryPng('data:image/svg+xml;base64,PHN2Zy8+'));
});
