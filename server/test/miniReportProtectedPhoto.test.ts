import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {sealMiniReportPhoto,openMiniReportPhoto,miniReportLockedPhotos} from '../src/services/miniReportProtectedPhoto.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const binding={id:id(1),reportOwnerId:id(2),reportId:id(3),organizationId:id(4),
  uploadedBy:id(2),scope:{kind:'truck',id:id(5)},authorityEpoch:'epoch-7',
  reportDigest:'a'.repeat(64),mediaType:'image/png'};
const bytes=Buffer.alloc(1200);Buffer.from('89504e470d0a1a0a','hex').copy(bytes);
const evidence={contentDigest:createHash('sha256').update(bytes).digest('hex'),
  mediaType:'image/png',processorRevision:'trusted-v1',reencoded:true,metadataStripped:true,malwareCleared:true};
const key=Buffer.alloc(32,7),keys=(v:string)=>v==='key-1'?key:null;
function sealed(b:unknown=binding){
  const r=sealMiniReportPhoto(b,bytes,evidence,'key-1',keys);
  assert.ok(r);return r;
}
const target={actorId:id(2),reportOwnerId:id(2),reportId:id(3)};
test('authenticated encrypted envelope round-trips with distinct random IVs',()=>{
  const a=sealed(),b=sealed();
  assert.notDeepEqual(a.iv,b.iv);assert.notDeepEqual(a.ciphertext,bytes);
  assert.deepEqual(openMiniReportPhoto(a,keys),bytes);
});
test('rejects missing evidence, MIME mismatch, digest mismatch, missing key and oversized input',()=>{
  for(const e of [null,{...evidence,metadataStripped:false},{...evidence,malwareCleared:false},
    {...evidence,mediaType:'image/jpeg'},{...evidence,contentDigest:'b'.repeat(64)}]){
    assert.equal(sealMiniReportPhoto(binding,bytes,e,'key-1',keys),null);
  }
  assert.equal(sealMiniReportPhoto(binding,bytes,evidence,'missing',keys),null);
  assert.equal(sealMiniReportPhoto(binding,Buffer.alloc(1400001),evidence,'key-1',keys),null);
});
test('denies tampering with report, organization, scope, epoch and uploader metadata',()=>{
  const e=sealed();
  for(const patch of [{reportId:id(9)},{organizationId:id(9)},{scope:{kind:'trailer',id:id(5)}},
    {authorityEpoch:'epoch-8'},{uploadedBy:id(9)},{id:id(9)}]){
    assert.equal(openMiniReportPhoto({...e,metadata:{...e.metadata,...patch}},keys),null);
  }
});
test('denies tampered ciphertext, tag, invalid key and unavailable historical key',()=>{
  const e=sealed(),c=Buffer.from(e.ciphertext),tag=Buffer.from(e.tag);
  c[10]^=1;tag[0]^=1;
  assert.equal(openMiniReportPhoto({...e,ciphertext:c},keys),null);
  assert.equal(openMiniReportPhoto({...e,tag},keys),null);
  assert.equal(openMiniReportPhoto(e,()=>Buffer.alloc(32,8)),null);
  assert.equal(openMiniReportPhoto(e,()=>null),null);
});
function mock(row:unknown){
  const calls:unknown[][]=[];
  const q={async one(sql:string,params:unknown[]){
    assert.match(sql,/for update/);calls.push(params);return row;
  }} as unknown as Queryable;
  return {q,calls};
}
test('locked evidence returns only safe planner metadata',async()=>{
  const h=mock({...sealed(),state:'protected_verified'});
  const out=await miniReportLockedPhotos(keys)(h.q,target,[id(1)],binding.reportDigest);
  assert.deepEqual(out,[{...binding,state:'protected_verified'}]);
  assert.deepEqual(h.calls,[[id(2),id(3),id(1)]]);
});
test('denies missing/revoked/cross-report/cross-actor/corrupt photos',async()=>{
  const e=sealed();
  for(const row of [null,{...e,state:'revoked'},
    {...sealed({...binding,reportId:id(9)}),state:'protected_verified'},
    {...sealed({...binding,uploadedBy:id(9)}),state:'protected_verified'},
    {...e,tag:Buffer.alloc(16),state:'protected_verified'}]){
    const h=mock(row);
    assert.equal(await miniReportLockedPhotos(keys)(h.q,target,[id(1)],binding.reportDigest),null);
  }
});
test('empty list requires no reads and duplicate/overbound IDs fail closed',async()=>{
  const h=mock(null),f=miniReportLockedPhotos(keys);
  assert.deepEqual(await f(h.q,target,[],binding.reportDigest),[]);
  assert.equal(await f(h.q,target,[id(1),id(1)],binding.reportDigest),null);
  assert.equal(await f(h.q,target,[1,2,3,4,5,6].map(id),binding.reportDigest),null);
  assert.equal(h.calls.length,0);
});
