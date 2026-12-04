import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Router,Raw,type Ctx } from '../src/http/router.ts';
import { signRepairSnapshot,verifyRepairManifest,repairSignatureMessage } from '../src/domain/miniRepairSigning.ts';
import { registerMiniRepairDownloadRoutes } from '../src/http/miniRepairDownloadRoutes.ts';
const row={family:'trailer:TEST',format:'display_reference',code:'001',description:'Test',scope:'Test only',source:'https://example.com/ref',repair:null};
const raw=Buffer.from(JSON.stringify({schema:2,publication:'research_only',rowCount:1,rows:[row]}));
const pair=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
const signed=signRepairSnapshot(raw,7,Buffer.from(pair.privateKey));
test('canonical signing message matches Android and binds version size digest',()=>{
  const m=signed.manifest;
  assert.equal(repairSignatureMessage(m).toString(),'traksos-mini-repair-v2\n7\n'+raw.length+'\n'+m.sha256+'\n');
  assert.equal(verifyRepairManifest(m,signed.publicSpki),true);
  assert.equal(verifyRepairManifest({...m,version:8},signed.publicSpki),false);
  assert.equal(verifyRepairManifest({...m,size:m.size+1},signed.publicSpki),false);
  assert.equal(verifyRepairManifest({...m,sha256:'0'.repeat(64)},signed.publicSpki),false);
  assert.equal(verifyRepairManifest(m,'bad'),false);
  const v1=Buffer.from(JSON.stringify({schema:1,publication:'research_only',rowCount:1,rows:[Object.fromEntries(Object.entries(row).filter(([k])=>k!=='repair'))]}));
  assert.throws(()=>signRepairSnapshot(v1,7,Buffer.from(pair.privateKey)),/schema 2/);
});
test('private delivery fails closed for key, signature, version and sandbox',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'mini-repair-sign-'));
  try{
    const path=join(dir,'snapshot.json');await writeFile(path,raw);
    const m=signed.manifest,key='a'.repeat(64);
    const env={MINI_REPAIR_RELEASE_ENABLED:'true',MINI_REPAIR_RELEASE_PATH:path,
      MINI_REPAIR_RELEASE_VERSION:String(m.version),MINI_REPAIR_RELEASE_BYTES:String(m.size),
      MINI_REPAIR_RELEASE_SHA256:m.sha256,MINI_REPAIR_RELEASE_SIGNATURE:m.signature,
      MINI_REPAIR_RELEASE_PUBLIC_KEY:signed.publicSpki,MINI_REPAIR_DOWNLOAD_KEY:key};
    let sandbox=false;
    const r=new Router();registerMiniRepairDownloadRoutes(r,env,()=>sandbox);
    const call=async(suffix:string,credential=key,query=''):Promise<unknown>=>{
      const match=r.match('GET','/api/mini/pilot-repair/'+suffix)!;
      return await match.route.handler({headers:{'x-mini-repair-key':credential},query:new URLSearchParams(query)} as unknown as Ctx);
    };
    await assert.rejects(call('manifest','b'.repeat(64)),{status:403});
    const metadata=await call('manifest');
    assert.ok(metadata&&typeof metadata==='object'&&'available' in metadata);
    assert.equal(metadata.available,true);
    const payload=await call('package',key,'version=7');
    assert.ok(payload instanceof Raw);assert.deepEqual(payload.body,raw);
    await assert.rejects(call('package',key,'version=6'),{status:404});
    env.MINI_REPAIR_RELEASE_VERSION='8';
    assert.deepEqual(await call('manifest'),{available:false});
    env.MINI_REPAIR_RELEASE_VERSION='7';env.MINI_REPAIR_RELEASE_PUBLIC_KEY='bad';
    assert.deepEqual(await call('manifest'),{available:false});
    env.MINI_REPAIR_RELEASE_PUBLIC_KEY=signed.publicSpki;
    await writeFile(path,Buffer.from(raw.toString().replace('Test only','Bad scope')));
    const fresh=new Router();registerMiniRepairDownloadRoutes(fresh,env,()=>false);
    const freshManifest=fresh.match('GET','/api/mini/pilot-repair/manifest')!;
    assert.deepEqual(await freshManifest.route.handler({headers:{'x-mini-repair-key':key},query:new URLSearchParams()} as unknown as Ctx),{available:false});
    sandbox=true;
    assert.deepEqual(await call('manifest'),{available:false});
    await assert.rejects(call('package',key,'version=7'),{status:404});
  }finally{await rm(dir,{recursive:true,force:true});}
});
