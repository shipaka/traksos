import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import { createMiniPilotArtifactReader,parseMiniPilotManifest,serveMiniPilotDownload } from '../src/http/miniPilotArtifact.ts';
test('mounted pilot requires matching real APK bytes and stable signer',async()=>{
  const root=await mkdtemp(join(tmpdir(),'mini-pilot-'));
  try{
    const bytes=Buffer.from('test fixture, not an APK'),pin='a'.repeat(64),versionCode=3;
    const m={available:true,channel:'pilot',versionCode,versionName:'0.3-pilot',packageName:'ru.traksos.minidiagnostic',
      path:'/downloads/mini/pilot/3/traksos-mini.apk',sha256:createHash('sha256').update(bytes).digest('hex'),signerSha256:pin,size:bytes.length};
    const read=createMiniPilotArtifactReader(root);
    assert.equal(await read(),null);
    await writeFile(join(root,'current.json'),JSON.stringify(m));
    await writeFile(join(root,'signer.sha256'),pin+'\n');
    assert.equal(await read(),null);
    await mkdir(join(root,'3'));await writeFile(join(root,'3','traksos-mini.apk'),bytes);
    assert.deepEqual((await read())?.bytes,bytes);
    await writeFile(join(root,'signer.sha256'),'b'.repeat(64));
    assert.equal(await read(),null);
    await writeFile(join(root,'signer.sha256'),pin);
    await writeFile(join(root,'3','traksos-mini.apk'),Buffer.alloc(bytes.length,0));
    assert.equal(await read(),null);
    assert.throws(()=>parseMiniPilotManifest({...m,path:'/downloads/../../secret'}));
    assert.throws(()=>parseMiniPilotManifest({...m,versionCode:2}));
  }finally{await rm(root,{recursive:true,force:true});}
});

test('verified public APK supports single ranges and strong If-Range without changing HEAD or availability',async()=>{
  const bytes=Buffer.from('0123456789'),sha256=createHash('sha256').update(bytes).digest('hex');
  const path='/downloads/mini/pilot/3/traksos-mini.apk',etag='"'+sha256+'"';
  const metadata=parseMiniPilotManifest({available:true,channel:'pilot',versionCode:3,versionName:'0.3-pilot',
    packageName:'ru.traksos.minidiagnostic',path,sha256,signerSha256:'a'.repeat(64),size:bytes.length});
  const server=createServer((req,res)=>{void serveMiniPilotDownload(req,res,false,async()=>({metadata,bytes}));});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  try {
    async function check(status:number,body:string,headers:Record<string,string>={},contentRange:string|null=null,method='GET'){
      const res=await fetch(origin+path,{method,headers});
      assert.equal(res.status,status);assert.equal(await res.text(),body);
      assert.equal(res.headers.get('content-range'),contentRange);
      assert.equal(res.headers.get('etag'),etag);
      assert.equal(res.headers.get('accept-ranges'),'bytes');
      assert.equal(res.headers.get('cache-control'),status===416?'no-store':'public, max-age=86400, immutable');
    }
    await check(200,'0123456789');
    await check(206,'345',{Range:'bytes=3-5','If-Range':etag},'bytes 3-5/10');
    await check(206,'89',{Range:'bytes=-2'},'bytes 8-9/10');
    await check(206,'789',{Range:'bytes=7-'},'bytes 7-9/10');
    await check(206,'789',{Range:'bytes=7-999'},'bytes 7-9/10');
    for(const range of ['bytes=10-','bytes=-0'])await check(416,'',{Range:range},'bytes */10');
    for(const range of ['bytes=3-2','bytes=bad','bytes=0-1,4-5','items=0-1'])
      await check(200,'0123456789',{Range:range});
    for(const validator of ['"other"','W/'+etag,'Mon, 14 Dec 2026 10:00:00 GMT'])
      await check(200,'0123456789',{Range:'bytes=3-5','If-Range':validator});
    await check(200,'',{Range:'bytes=3-5'},null,'HEAD');
    const wrong=await fetch(origin+path.replace('/3/','/4/'),{headers:{Range:'bytes=1-2'}});
    assert.equal(wrong.status,404);assert.equal(wrong.headers.get('cache-control'),'no-store');await wrong.text();
  }finally{await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));}
});
