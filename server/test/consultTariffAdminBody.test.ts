import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable,PassThrough} from 'node:stream';
import type {IncomingMessage} from 'node:http';
import {readConsultTariffAdminBody,validConsultTariffBodyTimeout} from '../src/http/consultTariffAdminBody.ts';
function request(chunks:Buffer[],length?:string,complete=true){
  return Object.assign(Readable.from(chunks,{objectMode:false}),{
    rawHeaders:length===undefined?[]:['Content-Length',length],complete,aborted:false
  }) as unknown as IncomingMessage;
}
test('strict timeout policy with no automatic default',()=>{
  for(const v of [undefined,0,249,15001,NaN,Infinity,'1000',1000.5])assert.equal(validConsultTariffBodyTimeout(v),false);
  assert.equal(validConsultTariffBodyTimeout(250),true);assert.equal(validConsultTariffBodyTimeout(15000),true);
});
test('bounded split UTF-8 bytes parse exactly once',async()=>{
  const rawBody='{"password":"тест"}',bytes=Buffer.from(rawBody);
  assert.deepEqual(await readConsultTariffAdminBody(request([bytes.subarray(0,14),bytes.subarray(14)],String(bytes.length)),1000),
    {kind:'prepared',rawBody,body:{password:'тест'}});
});
test('reject malformed UTF-8, BOM, invalid JSON, non-object and empty payload',async()=>{
  for(const bytes of [Buffer.from([0xc3,0x28]),Buffer.from('\uFEFF{}'),Buffer.from('{'),Buffer.from('[]'),Buffer.from('null'),Buffer.alloc(0)])
    assert.deepEqual(await readConsultTariffAdminBody(request([bytes]),1000),{kind:'deny'});
});
test('actual byte cap and declared length are both enforced',async()=>{
  const exact=Buffer.from('{"x":"'+ 'a'.repeat(2040)+'"}');
  assert.equal(exact.length,2048);
  assert.equal((await readConsultTariffAdminBody(request([exact]),1000)).kind,'prepared');
  for(const req of [request([exact,Buffer.from(' ')]),request([Buffer.from('{}')],'1'),request([Buffer.from('{}')],'3'),
    request([Buffer.from('{}')],'2049'),request([Buffer.from('{}')],'2',false)])
    assert.deepEqual(await readConsultTariffAdminBody(req,1000),{kind:'deny'});
});
test('absolute deadline destroys stalled stream without a parsed result',async()=>{
  const stream=new PassThrough();
  const req=Object.assign(stream,{rawHeaders:[],complete:false,aborted:false}) as unknown as IncomingMessage;
  stream.write(Buffer.from('{'));
  assert.deepEqual(await readConsultTariffAdminBody(req,250),{kind:'deny'});
  assert.equal(stream.destroyed,true);
});
test('stream errors return generic denial and never echo internal data',async()=>{
  const stream=new Readable({read(){this.destroy(new Error('synthetic sensitive text'));}});
  const req=Object.assign(stream,{rawHeaders:[],complete:false,aborted:false}) as unknown as IncomingMessage;
  assert.deepEqual(await readConsultTariffAdminBody(req,1000),{kind:'deny'});
});
