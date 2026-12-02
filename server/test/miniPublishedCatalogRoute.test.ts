import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Router,Raw } from '../src/http/router.ts';
import { encodeMiniPublishedCatalog } from '../src/domain/miniPublishedCatalog.ts';
import { registerMiniPublishedCatalogRoute,verifyMiniDistribution,MINI_CATALOG_MIME } from '../src/http/miniPublishedCatalogRoute.ts';
const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const pem=keys.privateKey.export({format:'pem',type:'pkcs8'}).toString();
const pub=keys.publicKey.export({format:'pem',type:'spki'}).toString();
const now=Math.floor(Date.now()/1000);
const b=encodeMiniPublishedCatalog([],1,now-1,now+3600,pem).envelope;
test('distribution verifies signature and freshness of exact binary package',()=>{
  assert.equal(verifyMiniDistribution(b,pub,now),1);
  assert.throws(()=>verifyMiniDistribution(b,pub,now+3600));
  const changed=Buffer.from(b);changed[11]^=1;
  assert.throws(()=>verifyMiniDistribution(changed,pub,now));
  assert.throws(()=>verifyMiniDistribution(Buffer.concat([b,Buffer.from([0])]),pub,now));
});
test('route requires authenticated driver audience and explicit enable',async()=>{
  const r=new Router();registerMiniPublishedCatalogRoute(r,{});
  const route=r.match('GET','/api/mini/published-catalog')!.route;
  assert.equal(route.auth,true);
  await assert.rejects(()=>route.handler({user:{roles:['insurer']}}),{status:403});
  await assert.rejects(()=>route.handler({user:{roles:['driver']}}),{status:503});
});
test('enabled route serves exact authenticated package without public caching',async()=>{
  const root=await mkdtemp(join(tmpdir(),'mini-catalog-'));
  try{
    const file=join(root,'catalog.bin'),key=join(root,'public.pem');
    await writeFile(file,b);await writeFile(key,pub);
    const r=new Router();registerMiniPublishedCatalogRoute(r,{MINI_CATALOG_DISTRIBUTION_ENABLED:'true',MINI_CATALOG_DISTRIBUTION_FILE:file,MINI_CATALOG_PUBLIC_KEY_FILE:key});
    const route=r.match('GET','/api/mini/published-catalog')!.route;
    const out=await route.handler({user:{roles:['driver']}});
    assert.ok(out instanceof Raw);assert.equal(out.mime,MINI_CATALOG_MIME);
    assert.deepEqual(out.body,b);assert.equal(out.headers['cache-control'],'private, no-store');
    await writeFile(file,Buffer.from('bad'));
    await assert.rejects(()=>route.handler({user:{roles:['driver']}}),{status:503});
  }finally{await rm(root,{recursive:true,force:true});}
});
