import test from 'node:test';
import assert from 'node:assert/strict';
import { miniEvent, miniPublishedRelease, registerMiniResearch } from '../src/services/miniResearch.ts';
import { Router } from '../src/http/router.ts';
import type { Db } from '../src/db/index.ts';

const row={id:'12345678-1234-4234-8234-123456789abc',vehicle:'TRAILER',route:'TRAILER_SIDE',format:'KWP_TRACE',
  origin:'AUTOCOM',reason:'NO_DICTIONARY',maker:'ТСР',part:'ABC-001',hw:'1',sw:'2',tokenKind:'KWP_SID',token:'RX D9',occurrences:1,apkVersion:2};
test('mini validates scope and excludes arbitrary data',()=>{
  assert.equal(miniEvent.safeParse(row).success,true);
  for(const patch of [{vehicle:'TRUCK'},{route:'TRAILER_FRONT'},{token:'RX D999'},{occurrences:0},{vin:'ABC'},{raw:'001122'}])
    assert.equal(miniEvent.safeParse({...row,...patch}).success,false);
});
test('release metadata only after explicit published flag',()=>{
  const env={MINI_RELEASE_VERSION_CODE:'3',MINI_RELEASE_VERSION_NAME:'0.3'};
  assert.equal(miniPublishedRelease(env).available,false);
  const r=miniPublishedRelease({...env,MINI_RELEASE_PUBLISHED:'true'});
  assert.equal(r.available,true);
  if(r.available){assert.equal(r.versionCode,3);assert.equal(r.packageName,'ru.traksos.minidiagnostic');}
  assert.equal(miniPublishedRelease({...env,MINI_RELEASE_PUBLISHED:'true',MINI_RELEASE_VERSION_CODE:'NaN'}).available,false);
});
test('admin endpoints protected and release endpoint public',()=>{
  const r=new Router();registerMiniResearch(r,{} as Db);
  for(const [method,path] of [['GET','/api/admin/mini-research/export'],['GET','/api/admin/mini-research/keys'],['POST','/api/admin/mini-research/keys'],['POST','/api/admin/mini-research/keys/123/revoke']])
    assert.deepEqual(r.match(method,path)?.route.auth,['admin']);
  assert.equal(r.match('GET','/api/mini/release')?.route.auth,false);
});
