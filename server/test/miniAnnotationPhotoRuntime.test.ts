import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {miniPhotoProcessor,parseMiniPhotoKeyring} from '../src/services/miniAnnotationPhotoRuntime.ts';

const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
function fixture(fill=3){
  const b=Buffer.alloc(1200,fill);b.set([255,216,255]);b.set([255,217],b.length-2);return b;
}
function setup(){
  let ready=true;let decoded=0;let scanned=0;let verdict='clear';let mutate=false;let mismatch=false;
  let output=fixture(4);
  const process=miniPhotoProcessor({ready:()=>ready,processorRevision:'jpeg_v1',
    sanitizer:{async sanitize(){decoded++;return Buffer.from(output);}},
    scanner:{async scan(bytes,request){
      scanned++;
      assert.equal(digest(bytes),request.contentDigest);
      if(mutate)bytes[50]^=1;
      return {...request,contentDigest:mismatch?'0'.repeat(64):request.contentDigest,status:verdict,scannerRevision:'scan_v1'};
    }}});
  return {process,counts:()=>[decoded,scanned],disable:()=>{ready=false;},
    verdict:(v:string)=>{verdict=v;},mutate:()=>{mutate=true;},mismatch:()=>{mismatch=true;},
    output:(b:Buffer)=>{output=b;}};
}
test('exact sanitized bytes and independent clear verdict produce bound evidence',async()=>{
  const h=setup();const input=fixture();const result=await h.process(input,'image/jpeg');
  assert.ok(result);assert.deepEqual(result.bytes,fixture(4));assert.deepEqual(input,fixture());
  assert.deepEqual(result.evidence,{contentDigest:digest(result.bytes),mediaType:'image/jpeg',
    processorRevision:'jpeg_v1',reencoded:true,metadataStripped:true,malwareCleared:true});
  assert.deepEqual(h.counts(),[1,1]);
});
test('disabled, unsupported or malformed input never invokes runtime',async()=>{
  const h=setup();
  assert.equal(await h.process(fixture(),'image/png'),null);
  assert.equal(await h.process(fixture(),'image/webp'),null);
  assert.equal(await h.process(Buffer.alloc(1200),'image/jpeg'),null);
  h.disable();assert.equal(await h.process(fixture(),'image/jpeg'),null);
  assert.deepEqual(h.counts(),[0,0]);
});
test('malformed output denies before scanner',async()=>{
  const h=setup();h.output(Buffer.alloc(1200));
  assert.equal(await h.process(fixture(),'image/jpeg'),null);assert.deepEqual(h.counts(),[1,0]);
});
test('scanner denial, mismatched digest and mutation fail closed',async()=>{
  for(const mode of ['infected','unknown','mismatch','mutate']){
    const h=setup();
    if(mode==='mismatch')h.mismatch();else if(mode==='mutate')h.mutate();else h.verdict(mode);
    assert.equal(await h.process(fixture(),'image/jpeg'),null);
    assert.deepEqual(h.counts(),[1,1]);
  }
});
test('missing scanner result and thrown dependency never mint evidence',async()=>{
  for(const scan of [async()=>null,async()=>{throw Error('offline');}]){
    const p=miniPhotoProcessor({ready:()=>true,processorRevision:'v1',
      sanitizer:{async sanitize(){return fixture();}},scanner:{scan}});
    assert.equal(await p(fixture(),'image/jpeg'),null);
  }
});
const material=(n:number)=>Buffer.alloc(32,n).toString('base64');
test('dedicated keyring retains old keys and returns independent copies',()=>{
  const ring=parseMiniPhotoKeyring(JSON.stringify({activeId:'v2',keys:[
    {id:'v1',keyBase64:material(1)},{id:'v2',keyBase64:material(2)}]}));
  assert.equal(ring.keyVersion,'v2');
  const first=ring.keys('v1');assert.ok(first);first.fill(0);
  assert.deepEqual(ring.keys('v1'),Buffer.alloc(32,1));
  assert.deepEqual(ring.keys('v2'),Buffer.alloc(32,2));assert.equal(ring.keys('unknown'),null);
});
test('ambiguous, zero, duplicate and incompatible key configurations fail closed',()=>{
  const valid={activeId:'v1',keys:[{id:'v1',keyBase64:material(1)}]};
  for(const raw of [JSON.stringify({...valid,activeId:'absent'}),
    JSON.stringify({activeId:'v.1',keys:[{id:'v.1',keyBase64:material(1)}]}),
    JSON.stringify({activeId:'v1',keys:[{id:'v1',keyBase64:material(0)}]}),
    JSON.stringify({...valid,keys:[...valid.keys,{id:'v2',keyBase64:material(1)}]}),
    '{"activeId":"v1","activeId":"v1","keys":'+JSON.stringify(valid.keys)+'}',
    JSON.stringify(valid,null,2)])
    assert.throws(()=>parseMiniPhotoKeyring(raw));
});
