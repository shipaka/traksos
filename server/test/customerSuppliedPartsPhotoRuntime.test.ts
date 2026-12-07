import assert from 'node:assert/strict';
import test from 'node:test';
import {parseCustomerPartsKeyring,BoundedCustomerPartsJpegSanitizer} from '../src/services/customerSuppliedPartsPhotoRuntime.ts';

const row=(id:string,n:number)=>({id,keyBase64:Buffer.alloc(32,n).toString('base64')});
const config=(activeId:string,keys:unknown[])=>JSON.stringify({activeId,keys});

test('active key and old decrypt-only keys are defensive copies',()=>{
  const keys=parseCustomerPartsKeyring(config('new',[row('old',7),row('new',8)]));
  const active=keys.active();assert.equal(active.id,'new');assert.deepEqual(active.key,Buffer.alloc(32,8));
  active.key.fill(0);assert.deepEqual(keys.active().key,Buffer.alloc(32,8));
  const old=keys.get('old')!;old.fill(0);
  assert.deepEqual(keys.get('old'),Buffer.alloc(32,7));assert.equal(keys.get('unknown'),null);
});
test('unknown active key and duplicate IDs or material are rejected',()=>{
  for(const input of [config('missing',[row('a',1)]),config('a',[row('a',1),row('a',2)]),
    config('a',[row('a',1),row('b',1)]),config('a',[]),config('a',[row('a',0)])]){
    assert.throws(()=>parseCustomerPartsKeyring(input),/invalid photo keyring/);
  }
});
test('invalid encoding, unknown fields, wrong size and malformed JSON rejected',()=>{
  for(const input of ['{}','{',config('a',[{...row('a',2),debug:true}]),
    config('a',[{id:'a',keyBase64:'xx'}]),config('a',[{id:'a',keyBase64:Buffer.alloc(31,2).toString('base64')}]),
    config('a',[{...row('a',2),keyBase64:row('a',2).keyBase64.replace(/=$/,'!')}])]){
    assert.throws(()=>parseCustomerPartsKeyring(input),/invalid photo keyring/);
  }
});
test('worker disallows relative executables and unbounded timeout',()=>{
  assert.throws(()=>new BoundedCustomerPartsJpegSanitizer('python3'));
  assert.throws(()=>new BoundedCustomerPartsJpegSanitizer('/usr/bin/python3',10001));
});
test('worker rejects invalid input without spawning', {skip:process.platform!=='linux'},async()=>{
  const worker=new BoundedCustomerPartsJpegSanitizer('/nonexistent/worker');
  await assert.rejects(worker.sanitize(Buffer.alloc(10)),/invalid photo input/);
  await assert.rejects(worker.sanitize(Buffer.alloc(8000001)),/invalid photo input/);
});
test('missing interpreter fails closed and releases concurrency slot',{skip:process.platform!=='linux'},async()=>{
  const worker=new BoundedCustomerPartsJpegSanitizer('/nonexistent/customer-parts-python',1000);
  for(let i=0;i<3;i++)await assert.rejects(worker.sanitize(Buffer.alloc(1024)),/photo decoder rejected input/);
});
