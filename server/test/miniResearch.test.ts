import test from 'node:test';
import assert from 'node:assert/strict';
import { miniEvent, miniPublishedRelease, miniPilotRelease, registerMiniResearch } from '../src/services/miniResearch.ts';
import { Router } from '../src/http/router.ts';
import type { Db } from '../src/db/index.ts';
import { groupFromEvent,reviewDecision,canTransition,groupFilters } from '../src/services/miniResearchReview.ts';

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

test('group preserves technical scope and ignores only event identity/count/APK',()=>{
  const base=groupFromEvent(row);
  assert.deepEqual(groupFromEvent({...row,id:'other',occurrences:3,apkVersion:4}),base);
  for(const patch of [{hw:'3'},{origin:'TRAKSOS'},{route:'TRAILER_DIRECT'},{token:'RX 99'}])
    assert.notDeepEqual(groupFromEvent({...row,...patch}),base);
});
test('review requires evidence, commit and release version',()=>{
  const v={group:groupFromEvent(row),revision:0,status:'VERIFIED',evidence:'manual reference',commitSha:'a'.repeat(40),releaseCode:null};
  assert.equal(reviewDecision.safeParse(v).success,true);
  assert.equal(reviewDecision.safeParse({...v,evidence:''}).success,false);
  assert.equal(reviewDecision.safeParse({...v,commitSha:''}).success,false);
  assert.equal(reviewDecision.safeParse({...v,status:'RELEASED'}).success,false);
  assert.equal(reviewDecision.safeParse({...v,status:'RELEASED',releaseCode:3}).success,true);
  assert.equal(canTransition('NEW','RELEASED'),false);
  assert.equal(canTransition('IN_REVIEW','VERIFIED'),true);
  assert.equal(canTransition('VERIFIED','RELEASED'),true);
  assert.equal(canTransition('RELEASED','IN_REVIEW'),true);
});
test('group list, decision and export are administrator-only',()=>{
  const r=new Router();registerMiniResearch(r,{} as Db);
  for(const [method,path] of [['GET','groups'],['POST','review'],['POST','group-export'],['POST','group-history']])
    assert.deepEqual(r.match(method,'/api/admin/mini-research/'+path)?.route.auth,['admin']);
});

test('structured decoder tokens are bounded and tied to the protocol',()=>{
 const truck={...row,vehicle:'TRUCK',route:'TRUCK_PORT'};
 for(const patch of [
  {format:'J1939_DM1',tokenKind:'J1939_RECORD',token:'SA 3 DM1 9D0003 CM 0'},
  {format:'J1587',tokenKind:'J1587_RECORD',token:'MID 128 DTC A030'},
  {format:'UDS_ISOTP',tokenKind:'UDS_RECORD',token:'DTC 123456 ST 08'},
  {format:'UDS',tokenKind:'UDS_NRC',token:'NRC 31'}])
  assert.equal(miniEvent.safeParse({...truck,...patch}).success,true);
 for(const patch of [
  {format:'J1939_DM1',tokenKind:'J1939_RECORD',token:'SA 254 DM1 9D0003 CM 0'},
  {format:'J1939_DM1',tokenKind:'J1939_RECORD',token:'SA 3 DM2 9D0003 CM 0'},
  {format:'J1587',tokenKind:'J1587_RECORD',token:'MID 127 DTC A030'},
  {format:'UDS',tokenKind:'UDS_RECORD',token:'DTC 123456 ST 08 0102'},
  {format:'UDS',tokenKind:'UDS_NRC',token:'NRC 78'},
  {format:'KWP_TRACE',tokenKind:'UDS_RECORD',token:'DTC 123456 ST 08'}])
  assert.equal(miniEvent.safeParse({...truck,...patch}).success,false);
});

 test('trailer offline UDS CAN imports retain route and token constraints',()=>{
  const formats=['UDS_ISOTP','CAN_ENVELOPE_UDS','CAN_WINDOW_UDS'];
  for(const format of formats) for(const route of ['TRAILER_FRONT','TRAILER_DIRECT']){
    const event={...row,route,format,tokenKind:'UDS_RECORD',token:'DTC 123456 ST 01'};
    assert.equal(miniEvent.safeParse(event).success,true);
    assert.equal(miniEvent.safeParse({...event,tokenKind:'UDS_NRC',token:'NRC 31'}).success,true);
    assert.equal(miniEvent.safeParse({...event,route:'TRAILER_SIDE'}).success,false);
    assert.equal(miniEvent.safeParse({...event,route:'TRAILER_UNKNOWN'}).success,false);
    assert.equal(miniEvent.safeParse({...event,tokenKind:'J1939_RECORD',token:'SA 3 DM1 9D0003 CM 0'}).success,false);
  }
});

 test('research filters accept only bounded scope and static sorting',()=>{
  assert.equal(groupFilters.safeParse({vehicle:'TRAILER',reason:'UNKNOWN_ECU',search:'ТСР 4801020630',sort:'REPEATED',page:'2'}).success,true);
  assert.equal(groupFilters.parse({}).sort,'RECENT');
  for(const patch of [{vehicle:'CAR'},{reason:'OTHER'},{sort:'g.group_key; drop table'},{page:'-1'},{search:'a'.repeat(81)},{search:'a\\nb'.replace('\\n','\n')},{extra:'1'}])
    assert.equal(groupFilters.safeParse(patch).success,false);
});

test('pilot release requires explicit publishing, stable signer and immutable path',()=>{
 const env={MINI_PILOT_PUBLISHED:'true',MINI_PILOT_VERSION_CODE:'27',MINI_PILOT_VERSION_NAME:'0.3-pilot',
 MINI_PILOT_APK_SHA256:'a'.repeat(64),MINI_PILOT_SIGNER_SHA256:'b'.repeat(64),MINI_PILOT_APK_BYTES:'4200000'};
 const r=miniPilotRelease(env);
 assert.equal(r.available,true);
 if(r.available){assert.equal(r.path,'/downloads/mini/pilot/27/traksos-mini.apk');assert.equal(r.channel,'pilot');}
 for(const patch of [{MINI_PILOT_PUBLISHED:'false'},{MINI_PILOT_SIGNER_SHA256:''},{MINI_PILOT_VERSION_CODE:'027'},{MINI_PILOT_APK_BYTES:'0'},{MINI_PILOT_VERSION_CODE:'2147483648'}])
  assert.equal(miniPilotRelease({...env,...patch}).available,false);
 assert.equal(miniPublishedRelease(env).available,false);
});
