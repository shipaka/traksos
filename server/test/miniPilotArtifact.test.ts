import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createMiniPilotArtifactReader,parseMiniPilotManifest } from '../src/http/miniPilotArtifact.ts';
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
