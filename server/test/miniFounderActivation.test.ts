import test from 'node:test';
import assert from 'node:assert/strict';
import {founderCodeDigest,founderActivationConfig,matchFounderCredential,normalizeFounderCode} from '../src/domain/miniFounderActivation.ts';
import {registerMiniFounderActivation} from '../src/services/miniFounderActivation.ts';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
const phones=['+79000000011','+79000000012','+79000000013'];
const codes=['ABCDEFGHIJKLMNOPQRST','BCDEFGHIJKLMNOPQRSTU','CDEFGHIJKLMNOPQRSTUV'];
const env={MINI_FOUNDER_ACTIVATION_ENABLED:'true',MINI_FOUNDER_PHONES:phones.join(','),MINI_FOUNDER_CODE_SHA256:phones.map((p,i)=>founderCodeDigest(p,codes[i])).join(',')};
test('founder code bound to one phone, exactly three config entries, opt in only',()=>{
  const cfg=founderActivationConfig(env);
  assert.equal(cfg.length,3);
  assert.equal(matchFounderCredential(cfg,phones[0],'abcd-efgh-ijkl-mnop-qrst')?.slot,1);
  assert.equal(matchFounderCredential(cfg,phones[1],codes[0]),null);
  assert.equal(matchFounderCredential(cfg,phones[0],'123456'),null);
  assert.equal(normalizeFounderCode('invalid'),null);
  assert.deepEqual(founderActivationConfig({...env,MINI_FOUNDER_ACTIVATION_ENABLED:'false'}),[]);
  assert.throws(()=>founderActivationConfig({...env,MINI_FOUNDER_CODE_SHA256:'bad'}));
});
test('sandbox and disabled config do not touch database',async()=>{
  for(const sandbox of [true,false]){
    const r=new Router();registerMiniFounderActivation(r,{driver:'pg'} as Db,{...env,MINI_FOUNDER_ACTIVATION_ENABLED:'false'},()=>sandbox);
    const route=r.match('POST','/api/mini/founder/challenge')?.route;
    assert.ok(route);
    await assert.rejects(async()=>route.handler({body:{phone:phones[0],code:codes[0]}}),/Activation unavailable/);
  }
});
