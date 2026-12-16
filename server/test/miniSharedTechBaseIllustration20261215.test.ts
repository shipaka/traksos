import test from 'node:test';
import assert from 'node:assert/strict';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {parseMiniTechBaseIllustrations,readMiniTechBaseIllustration,MINI_ILLUSTRATION_MAX_KEYS,MINI_ILLUSTRATION_MAX_BYTES} from '../src/domain/miniSharedTechBaseIllustration.ts';
import type {Db} from '../src/db/index.ts';

const sample='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 330"><path d="M1 1h2"/></svg>';
test('generated graphic parser restricts exact revision, format and vectors',()=>{
 const map=parseMiniTechBaseIllustrations(JSON.stringify({'r1:actros-door-dtc-a16-40f0e3':[sample]}));
 assert.equal(map['r1:actros-door-dtc-a16-40f0e3'][0],sample);
 assert.equal(map['r2:actros-door-dtc-a16-40f0e3'],undefined);
 for(const wrong of [{'actros-no-revision':[sample]},{'r1:actros':[]},{'r1:actros':[sample.replace('</svg>','<image href="x"/></svg>')]}]){
  assert.throws(()=>parseMiniTechBaseIllustrations(JSON.stringify(wrong)));
 }
});

test('manifest bounds exact keyed illustrations and actual UTF-8 bytes',()=>{
 const entries=Object.fromEntries(Array.from({length:MINI_ILLUSTRATION_MAX_KEYS},(_,i)=>['r1:figure-'+i,[sample]]));
 assert.equal(Object.keys(parseMiniTechBaseIllustrations(JSON.stringify(entries))).length,MINI_ILLUSTRATION_MAX_KEYS);
 assert.throws(()=>parseMiniTechBaseIllustrations(JSON.stringify({...entries,'r1:overflow':[sample]})),/Invalid illustration manifest/);
 assert.throws(()=>parseMiniTechBaseIllustrations(' '.repeat(MINI_ILLUSTRATION_MAX_BYTES+1)),/Illustration manifest exceeds limit/);
 assert.throws(()=>parseMiniTechBaseIllustrations('я'.repeat(MINI_ILLUSTRATION_MAX_BYTES/2+1)),/Illustration manifest exceeds limit/);
});

test('three PowerShift and exact A16/A17 graphics require a valid master session and exact revision',
 {skip:process.env.QA_REQUIRE_MINI_FIGURES!=='1'},async()=>{
 const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED','MINI_TECHBASE_SHARED_ENABLED'] as const;
 const initial=flags.map(flag=>process.env[flag]);flags.forEach(flag=>process.env[flag]='true');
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
 const read=async(id:string,version='r1')=>{
  const hit=r.match('GET','/api/mini/techbase/materials/'+id+'/'+version+'/illustration')!;
  return hit.route.handler({params:hit.params,headers:{'x-mini-subscription-key':key},query:new URLSearchParams()} as unknown as Ctx);
 };
 const readCard=async(id:string,version='r1')=>{
  const hit=r.match('GET','/api/mini/techbase/materials/'+id+'/'+version)!;
  return hit.route.handler({params:hit.params,headers:{'x-mini-subscription-key':key},query:new URLSearchParams()} as unknown as Ctx);
 };
 const a16='actros-door-dtc-a16-40f0e3',a17='actros-door-dtc-a17-40f0e3';
 const series=[
  ['mercedes-actros-mp4-powershift-a5-tcm','actros-963-715-a5',2],
  ['mercedes-actros-mp4-powershift-y900-positioner','actros-963-715-y900',2],
  ['mercedes-actros-mp4-powershift-b505-oil-temperature','actros-963-715-b505',1],
  [a16,'actros-door-dtc-a16-40f0e3',1],[a17,'actros-door-dtc-a17-40f0e3',1],
 ] as const;
 try{
  for(const [id,sketch,count] of series){
   const svg=await readMiniTechBaseIllustration(sketch,'r1');
   assert.equal(svg?.length,count);
   assert.deepEqual(await read(id),{accountId:account,id,version:'r1',format:'svg-panels-v1',svg});
  }
  for(const [idx,[id]] of series.slice(0,3).entries()){
   const response=await readCard(id) as {accountId:string;material:{id:string;models:string[];materialParameters?:{version:string;rows:{value:string;unit:string;condition:string}[]}}};
   assert.equal(response.accountId,account);
   assert.equal(response.material.id,id);
   assert.deepEqual(response.material.models,['Actros MP4']);
   if(idx===2){
    assert.equal(response.material.materialParameters?.version,'r1');
    assert.equal(response.material.materialParameters?.rows[0].value,'3');
    assert.equal(response.material.materialParameters?.rows[0].unit,'конт.');
    assert.match(response.material.materialParameters?.rows[0].condition??'',/назначение контактов не подтверждено/);
   }else assert.equal(response.material.materialParameters,undefined);
  }
  await assert.rejects(readCard(series[2][0],'r2'),{status:404});
  assert.notDeepEqual(await readMiniTechBaseIllustration(series[3][1],'r1'),await readMiniTechBaseIllustration(series[4][1],'r1'));
  await assert.rejects(read(a16,'r2'),{status:404});
  await assert.rejects(read('maz-dch8167-1-can-reference'),{status:404});
  roles=['driver'];await assert.rejects(read(a16),{status:403});roles=['master'];
  revoked=true;await assert.rejects(read(a16),{status:403});revoked=false;
  delete process.env[flags[2]];await assert.rejects(read(a16),{status:404});
 }finally{flags.forEach((f,i)=>{if(initial[i]===undefined)delete process.env[f];else process.env[f]=initial[i];});}
});
