import test from 'node:test';
import assert from 'node:assert/strict';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {ACTROS_963_CPC_PEDAL} from '../src/domain/techbaseActros963CpcPedal.ts';
import {ACTROS_963_RETARDER_DTC} from '../src/domain/techbaseActros963RetarderDtc.ts';
import {ACTROS_963_TCM_DTC} from '../src/domain/techbaseActros963TcmDtc.ts';
import {ACTROS_963_TCM_VALVES} from '../src/domain/techbaseActros963TcmValves.ts';
import {ACTROS_963_TCM_SINGLE_VALVES,ACTROS_963_TCM_SHIFT_VALVES,ACTROS_963_TCM_LAST_VALVES} from '../src/domain/techbaseActros963TcmSingleValves.ts';
import {ACTROS_963_TCM_SENSOR_DTC} from '../src/domain/techbaseActros963TcmSensorDtc.ts';
import {MINI_FAULT_REFERENCE_WARNING} from '../src/domain/miniSharedTechBase.ts';
import {readMiniTechBaseIllustration} from '../src/domain/miniSharedTechBaseIllustration.ts';
import type {Db} from '../src/db/index.ts';

test('approved CPC, RCM and PowerShift artwork follows each exact card ID without promoting reference-only year or entitlement',
 {skip:process.env.QA_REQUIRE_MINI_FIGURES!=='1'},async()=>{
 const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED','MINI_TECHBASE_SHARED_ENABLED'] as const;
 const previous=flags.map(flag=>process.env[flag]);flags.forEach(flag=>process.env[flag]='true');
 const account='12345678-1234-4234-8234-123456789abc',key='c'.repeat(64);
 let roles=['master'],revoked=false;
 const q={one:async(sql:string)=>{
  if(sql.includes('select owner_id from mini_subscriptions'))return{owner_id:account};
  if(sql.includes('select id from users'))return{id:account};
  if(sql.includes('select * from mini_subscriptions'))return{owner_id:account,account_id:account,key_hash:'fixture',expires_at:new Date(Date.now()+60000),revoked_at:revoked?new Date():null};
  if(sql.includes('select roles from users'))return {roles};
  throw new Error('unexpected query');
 }};
 const db={tx:async(fn:(v:typeof q)=>Promise<unknown>)=>fn(q)} as unknown as Db;
 const r=new Router();registerMiniSubscriptions(r,db);
 const invoke=async(route:string,query=new URLSearchParams(),credential=key)=>{
  const hit=r.match('GET',route)!;
  return hit.route.handler({params:hit.params,headers:{'x-mini-subscription-key':credential},query} as unknown as Ctx);
 };
 const fault='/api/mini/techbase/fault';
 const material='/api/mini/techbase/materials/';
 const lookup=(ecu:string,code:string,year='2011',model='Actros MP4',version='r1')=>invoke(fault,new URLSearchParams({make:'Mercedes-Benz',model,ecu,code,year,version}));
 const illustration=(id:string,version='r1')=>invoke(material+id+'/'+version+'/illustration');
 const cards=[...ACTROS_963_CPC_PEDAL.filter(d=>d.materialDiagnosticKey),...ACTROS_963_RETARDER_DTC,...ACTROS_963_TCM_VALVES,...ACTROS_963_TCM_SINGLE_VALVES,...ACTROS_963_TCM_SHIFT_VALVES,...ACTROS_963_TCM_LAST_VALVES,...ACTROS_963_TCM_SENSOR_DTC];
 const rendered=new Set<string>();
 try{
  assert.equal(cards.length,107);
  assert.equal(cards.filter(d=>d.materialDiagnosticKey?.ecu==='A5').length,78);
  for(const d of cards){
   const {ecu,code}=d.materialDiagnosticKey!;
   const svg=await readMiniTechBaseIllustration(d.illustratedMaterial!.placementSketch!,'r1');
   assert.equal(svg?.length,1,d.id);assert.ok(svg?.[0].includes(d.illustratedMaterial!.placementSketch!),d.id);
   rendered.add(svg![0]);
   for(const year of ['2011','2026']){
    const result=await lookup(ecu,code,year) as {material:{id:string,warning:string,illustratedMaterial:{notes:unknown}},matchScope:string};
    assert.equal(result.material.id,d.id);assert.equal(result.matchScope,'reference-only');
    assert.equal(result.material.warning,MINI_FAULT_REFERENCE_WARNING+' '+d.warning);assert.ok(result.material.illustratedMaterial.notes);
   }
   assert.deepEqual(await illustration(d.id),{accountId:account,id:d.id,version:'r1',format:'svg-panels-v1',svg});
   await assert.rejects(lookup(ecu,code,'2000'),{status:404});
   await assert.rejects(lookup(ecu,code,'2011','Actros MP3'),{status:404});
   await assert.rejects(illustration(d.id,'r2'),{status:404});
  }
  assert.equal(rendered.size,35);
  const sample=cards[0];await assert.rejects(lookup('A17',sample.materialDiagnosticKey!.code),{status:404});
  const a5=ACTROS_963_TCM_VALVES[0];
  await assert.rejects(lookup('A3',a5.materialDiagnosticKey!.code),{status:404});
  const fallback=ACTROS_963_TCM_DTC[0];
  const result=await lookup('A5',fallback.materialDiagnosticKey!.code) as {material:{id:string,illustratedMaterial:{notes:unknown,path:unknown}}};
  assert.equal(result.material.id,fallback.id);assert.ok(result.material.illustratedMaterial.notes);assert.ok(result.material.illustratedMaterial.path);
  await assert.rejects(illustration(fallback.id),{status:404});
  await assert.rejects(lookup('A5',fallback.materialDiagnosticKey!.code,'2000'),{status:404});
  await assert.rejects(lookup('A3',fallback.materialDiagnosticKey!.code),{status:404});
  roles=['driver'];await assert.rejects(illustration(sample.id),{status:403});
  await assert.rejects(illustration(a5.id),{status:403});
  await assert.rejects(lookup('A5',fallback.materialDiagnosticKey!.code),{status:403});roles=['master'];
  revoked=true;await assert.rejects(illustration(sample.id),{status:403});revoked=false;
  await assert.rejects(invoke(material+sample.id+'/r1/illustration',new URLSearchParams(),'broken'),{status:403});
  delete process.env[flags[2]];await assert.rejects(illustration(sample.id),{status:404});
 }finally{flags.forEach((f,i)=>{if(previous[i]===undefined)delete process.env[f];else process.env[f]=previous[i];});}
});
