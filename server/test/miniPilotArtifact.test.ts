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

test('verified public Mini download honors a single byte range without changing availability',async()=>{
  const root=await mkdtemp(join(tmpdir(),'mini-range-'));
  const bytes=Buffer.from([0,255,1,128,4,0,6,9,254,15]);
  const sha256=createHash('sha256').update(bytes).digest('hex'),pin='a'.repeat(64),versionCode=3;
  const path='/downloads/mini/pilot/3/traksos-mini.apk',etag='"'+sha256+'"';
  const metadata={available:true,channel:'pilot',versionCode,versionName:'0.3-pilot',
    packageName:'ru.traksos.minidiagnostic',path,sha256,signerSha256:pin,size:bytes.length};
  const read=createMiniPilotArtifactReader(root);
  let reads=0,sandbox=false;
  const server=createServer((req,res)=>{void serveMiniPilotDownload(req,res,sandbox,()=>{reads++;return read();});});
  try{
    await mkdir(join(root,'3'));await writeFile(join(root,'3','traksos-mini.apk'),bytes);
    await writeFile(join(root,'current.json'),JSON.stringify(metadata));
    await writeFile(join(root,'signer.sha256'),pin+'\n');
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    async function check(status:number,body:Buffer,headers:Record<string,string>={},contentRange:string|null=null,method='GET',url=path){
      const res=await fetch(origin+url,{method,headers});
      assert.equal(res.status,status,JSON.stringify(headers));
      const bodyBytes=Buffer.from(await res.arrayBuffer());
      assert.deepEqual(bodyBytes,body);
      assert.equal(res.headers.get('content-range'),contentRange);
      assert.equal(res.headers.get('etag'),status===404?null:etag);
      assert.equal(res.headers.get('accept-ranges'),status===404?null:'bytes');
      assert.equal(res.headers.get('cache-control'),status>=400?'no-store':'public, max-age=86400, immutable');
      if(status!==404){
        assert.equal(res.headers.get('content-length'),String(method==='HEAD'?bytes.length:body.length));
        assert.equal(res.headers.get('content-type'),'application/vnd.android.package-archive');
      }
      return bodyBytes;
    }
    const empty=Buffer.alloc(0),notFound=Buffer.from('Not found'),huge='9'.repeat(80);
    await check(200,bytes);
    const first=await check(206,bytes.subarray(0,4),{Range:'bytes=0-3'},'bytes 0-3/10');
    const rest=await check(206,bytes.subarray(4),{Range:'bytes=4-','If-Range':etag},'bytes 4-9/10');
    assert.equal(createHash('sha256').update(Buffer.concat([first,rest])).digest('hex'),sha256);
    await check(206,bytes.subarray(8),{Range:'bytes=-2'},'bytes 8-9/10');
    await check(206,bytes.subarray(7),{Range:'bytes=0007-'+huge},'bytes 7-9/10');
    await check(206,bytes,{Range:'bytes=-'+huge},'bytes 0-9/10');
    for(const range of ['bytes=10-','bytes=-000','bytes='+huge+'-','bytes='+huge+'-'+huge])
      await check(416,empty,{Range:range},'bytes */10');
    for(const range of ['bytes=3-2','bytes=-','bytes=bad','bytes=0-1,4-5','items=0-1','bytes=1e2-','bytes='+huge+'-'+huge.slice(1)])
      await check(200,bytes,{Range:range});
    for(const validator of ['"other"','W/'+etag,'Mon, 14 Dec 2026 10:00:00 GMT',etag+', '+etag])
      await check(200,bytes,{Range:'bytes=10-','If-Range':validator});
    await check(200,empty,{Range:'bytes=2-3'},null,'HEAD');
    await check(404,notFound,{Range:'bytes=1-2'},null,'GET',path.replace('/3/','/4/'));
    await check(404,empty,{Range:'bytes=1-2'},null,'HEAD',path.replace('/3/','/4/'));
    const beforeSandbox=reads;
    sandbox=true;
    await check(404,notFound,{Range:'bytes=1-2'});
    await check(404,empty,{Range:'bytes=1-2'},null,'HEAD');
    assert.equal(reads,beforeSandbox);
    sandbox=false;
    await writeFile(join(root,'3','traksos-mini.apk'),Buffer.alloc(bytes.length,42));
    await check(404,notFound,{Range:'bytes=1-2','If-Range':etag});
  }finally{
    try{if(server.listening)await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));}
    finally{await rm(root,{recursive:true,force:true});}
  }
});
