import test from 'node:test';
import assert from 'node:assert/strict';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';
import {techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {ACTROS_963_DOOR_DTC} from '../src/domain/techbaseActros963DoorDtc.ts';
import type {Db} from '../src/db/index.ts';

test('Mini reads the same approved exact TechBase revision with active master entitlement',async()=>{
 const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED','MINI_TECHBASE_SHARED_ENABLED'] as const;
 const initial=flags.map(flag=>process.env[flag]);
 const account='12345678-1234-4234-8234-123456789abc',key='c'.repeat(64);
 let roles=['master'],expired=false,revoked=false,enabledUser=true;
 const q={one:async(sql:string)=>{
  if(sql.includes('select owner_id from mini_subscriptions'))return{owner_id:account};
  if(sql.includes('select id from users'))return enabledUser?{id:account}:null;
  if(sql.includes('select * from mini_subscriptions'))return{owner_id:account,account_id:account,key_hash:'fixture',expires_at:new Date(Date.now()+(expired?-1:60000)),revoked_at:revoked?new Date():null};
  if(sql.includes('select roles from users'))return {roles};
  throw new Error('unexpected query');
 }};
 const db={tx:async(fn:(v:typeof q)=>Promise<unknown>)=>fn(q)} as unknown as Db;
 const r=new Router();registerMiniSubscriptions(r,db);
 const read=async(route:string,query:URLSearchParams,credential=key)=>{
  const hit=r.match('GET',route)!;
  return hit.route.handler({params:hit.params,headers:{'x-mini-subscription-key':credential},query} as unknown as Ctx);
 };
 const select=(ecu:string,code:string,make='Mercedes-Benz',model='Actros MP4',version='r1')=>new URLSearchParams({make,model,ecu,code,version});
 const first=ACTROS_963_DOOR_DTC.find(x=>x.materialDiagnosticKey?.ecu==='A16')!;
 const other=ACTROS_963_DOOR_DTC.find(x=>x.materialDiagnosticKey?.ecu==='A17'&&x.materialDiagnosticKey?.code===first.materialDiagnosticKey?.code)!;
 const code=first.materialDiagnosticKey!.code;
 const detail='/api/mini/techbase/materials/';
 const fault='/api/mini/techbase/fault';
 const structure='/api/mini/techbase/structure';
 const browse=(query=new URLSearchParams(),credential=key)=>read(structure,query,credential) as Promise<ReturnType<typeof makeTechFolderDirectory>&{accountId:string}>;
 const lookup=(params=select('A16',code),credential=key)=>read(fault,params,credential);
 try{
  process.env[flags[0]]='true';process.env[flags[1]]='true';delete process.env[flags[2]];
  await assert.rejects(lookup(),{status:404});
  await assert.rejects(browse(),{status:404});
  await assert.rejects(read(detail+first.id+'/r1',new URLSearchParams()),{status:404});
  assert.ok(await read(detail+'maz-dch8167-1-can-reference/r1',new URLSearchParams()));
  process.env[flags[2]]='true';
  const directory=await browse();
  assert.equal(directory.accountId,account);
  const same=makeTechFolderDirectory(techBaseDirectoryForRoles(roles,'master'));
  assert.deepEqual(directory.brands,same.brands);
  assert.deepEqual(directory.systems,same.systems);
  assert.deepEqual(directory.channels,same.channels);
  assert.ok(directory.brands.find(v=>v.id==='scania')?.series.some(v=>v.id==='r420'));
  assert.deepEqual(directory.placements.map(v=>v.ref),same.placements.map(v=>v.ref));
  assert.equal(directory.placements.find(v=>v.ref.id===first.id)?.subtype,'door-a16');
  assert.equal(directory.placements.find(v=>v.ref.id===other.id)?.subtype,'door-a17');
  assert.doesNotMatch(JSON.stringify(directory),/https?:|placementSketch|sourceRef|sourceUrl|<svg/i);
  await assert.rejects(browse(new URLSearchParams({audience:'driver'})),{status:400});
  await assert.rejects(browse(new URLSearchParams(),'broken'),{status:403});
  for(const [card,ecu] of [[first,'a16'],[other,'a17']] as const){
   const exact=techBaseIllustratedVersionForRoles(roles,'master',card.id,'r1');
   assert.ok(exact?.illustratedMaterial.placementSketch);
   assert.ok(exact?.illustratedMaterial.notes?.checks);
   const referenceOnly={accountId:account,material:{...exact,warning:'Справочно: год выпуска не подтверждён полностью. Не считать карточку точной для этой машины. '+exact.warning},matchScope:'reference-only',requestedYear:null};
   assert.deepEqual(await lookup(select(ecu,code.toLowerCase())),referenceOnly);
   assert.deepEqual(await lookup(select(ecu,code,'Ｍercedes-Benz','ACTROS  ＭＰ４')),referenceOnly);
   assert.deepEqual(await read(detail+card.id+'/r1',new URLSearchParams()),{accountId:account,material:exact});
  }
  for(const bad of [select('A5',code),select('A16','FFFFFF'),select('A16',code,'Mercedes-Benz','Actros MP3'),
    select('A16',code,'Scania'),select('A16',code,'Mercedes-Benz','Actros MP4','r2')]){
   await assert.rejects(lookup(bad),{status:404});
  }
  const repeated=select('A16',code);repeated.append('ecu','A17');
  await assert.rejects(lookup(repeated),{status:400});
  const noEcu=select('A16',code);noEcu.delete('ecu');
  await assert.rejects(lookup(noEcu),{status:400});
  await assert.rejects(lookup(select('A16',code),'broken'),{status:403});
  roles=['driver'];await assert.rejects(lookup(),{status:403});await assert.rejects(browse(),{status:403});roles=['master'];
  expired=true;await assert.rejects(lookup(),{status:403});expired=false;
  revoked=true;await assert.rejects(lookup(),{status:403});await assert.rejects(browse(),{status:403});revoked=false;
  enabledUser=false;await assert.rejects(lookup(),{status:403});enabledUser=true;
  process.env[flags[1]]='false';await assert.rejects(lookup(),{status:403});
  assert.equal(r.match('POST',fault),null);
 }finally{
  flags.forEach((f,i)=>{if(initial[i]===undefined)delete process.env[f];else process.env[f]=initial[i];});
 }
});
