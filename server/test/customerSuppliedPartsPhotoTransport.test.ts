import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BoundedCustomerPartsJpegSanitizer} from '../src/services/customerSuppliedPartsPhotoRuntime.ts';

const linux={skip:process.platform!=='linux',timeout:15000};
const input=Buffer.alloc(1024,65);
async function fixture(body:string,run:(path:string)=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'traksos-photo-transport-'));
  try{
    const path=join(dir,'interpreter');
    await writeFile(path,'#!/bin/sh\n'+body+'\n',{mode:0o700});
    await run(path);
  }finally{await rm(dir,{recursive:true,force:true});}
}

test('timeout kills descendants holding pipes and frees the slot',linux,async()=>{
  await fixture('/bin/cat >/dev/null\n/bin/sleep 4 &\nexit 0',async path=>{
    const worker=new BoundedCustomerPartsJpegSanitizer(path,200);
    const start=performance.now();
    await assert.rejects(worker.sanitize(input),/photo decoder rejected input/);
    assert.ok(performance.now()-start<3000,'descendant retained pipes beyond timeout');
  });
});

test('two workers share capacity across instances and release on failure',linux,async()=>{
  await fixture('/bin/cat >/dev/null\nexec /bin/sleep 4',async path=>{
    const a=new BoundedCustomerPartsJpegSanitizer(path,250);
    const b=new BoundedCustomerPartsJpegSanitizer(path,250);
    const first=assert.rejects(a.sanitize(input),/photo decoder rejected input/);
    const second=assert.rejects(b.sanitize(input),/photo decoder rejected input/);
    try{await assert.rejects(a.sanitize(input),/photo decoder busy/);}
    finally{await Promise.all([first,second]);}
    await assert.rejects(b.sanitize(input),/photo decoder rejected input/);
  });
});

test('oversized child output is rejected even when process would exit normally',linux,async()=>{
  await fixture('/bin/cat >/dev/null\n/usr/bin/head -c 1400001 /dev/zero',async path=>{
    const worker=new BoundedCustomerPartsJpegSanitizer(path,3000);
    await assert.rejects(worker.sanitize(input),/photo decoder rejected input/);
  });
});

test('short and invalid marker output cannot become a photo',linux,async()=>{
  for(const body of ['printf short','/usr/bin/head -c 1024 /dev/zero']){
    await fixture('/bin/cat >/dev/null\n'+body,async path=>{
      const worker=new BoundedCustomerPartsJpegSanitizer(path,3000);
      await assert.rejects(worker.sanitize(input),/photo decoder/);
    });
  }
});
