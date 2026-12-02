import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync,verify } from 'node:crypto';
import { encodeMiniPublishedCatalog } from '../src/domain/miniPublishedCatalog.ts';
import { dtcIdentity,dtcRevision,type DtcContent,type PublishedDtc } from '../src/domain/sharedDtcCatalog.ts';
const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const pem=keys.privateKey.export({type:'pkcs8',format:'pem'}).toString();
const issued=1796238000,expires=issued+86400;
const d:DtcContent={protocol:'J1939',make:'TEST',ecu:'EDC',code:'171:20',title_en:'Synthetic',title_ru:'Тест',
  detail_en:null,detail_ru:null,source_url:'https://example.invalid/manual',source_license:'test',review_state:'approved',
  applicability:[{id:'a',vehicle_kind:'truck',vehicle_make:'TEST',vehicle_model:'T1',generation:'G2',year_from:2020,year_to:2025,
    component_variant:'V1',system_name:'EDC',evidence_url:'https://example.invalid/evidence'}]};
function row(c:DtcContent=d):PublishedDtc{return {...c,id:dtcIdentity(c),revision:dtcRevision(c),audience:'driver'};}
const encode=(records:PublishedDtc[])=>encodeMiniPublishedCatalog(records,7,issued,expires,pem);
test('signed binary framing binds sequence, validity and exact payload',()=>{
  const {envelope:b,rows}=encode([row()]);
  assert.equal(rows,1);assert.equal(b.subarray(0,8).toString(),'TRAKDTC1');
  assert.equal(b.readUInt32BE(8),7);assert.equal(b.readBigUInt64BE(12),BigInt(issued));
  assert.equal(b.readBigUInt64BE(20),BigInt(expires));const end=32+b.readUInt32BE(28);
  assert.equal(b.readUInt32BE(32),1);assert.equal(b.readUInt32BE(end),b.length-end-4);
  assert.equal(verify('sha256',b.subarray(0,end),keys.publicKey,b.subarray(end+4)),true);
  const tampered=Buffer.from(b.subarray(0,end));tampered[11]^=1;
  assert.equal(verify('sha256',tampered,keys.publicKey,b.subarray(end+4)),false);
});
test('withholds master, candidate, scoped, stale revision, wrong protocol and incomplete applicability',()=>{
  const rows=[{...row(),audience:'master' as const},row({...d,review_state:'unverified'}),row({...d,ecu:'SCOPE-SHA256:TEST'}),
    {...row(),title_ru:'changed'},row({...d,protocol:'OEM'}),row({...d,code:'171:32'}),
    row({...d,applicability:[{...d.applicability[0],year_from:null}]}),
    row({...d,applicability:[{...d.applicability[0],component_variant:'*'}]})];
  assert.equal(encode(rows).rows,0);
});
test('rejects duplicate associations, wrong signing key and invalid release window',()=>{
  assert.throws(()=>encode([row(),row()]),/Duplicate/);
  const other=generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}).toString();
  assert.throws(()=>encodeMiniPublishedCatalog([],7,issued,expires,other),/P-256/);
  assert.throws(()=>encodeMiniPublishedCatalog([],0,issued,expires,pem));
  assert.throws(()=>encodeMiniPublishedCatalog([],7,issued,issued+8*86400,pem));
});
