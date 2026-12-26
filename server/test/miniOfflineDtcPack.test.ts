import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setup} from './helpers.ts';
import {dtcRevision,type DtcContent,type DtcApplicability} from '../src/domain/sharedDtcCatalog.ts';
import {buildMiniOfflineDtcPack,parseMiniOfflineDtcScope,OFFLINE_TTL_MS} from '../src/domain/miniOfflineDtcPack.ts';

const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const query='kind=truck&make=Example&model=T1&year=2023&variant=V1&generation=G1';
const a0:DtcApplicability={id:'exact',vehicle_kind:'truck',vehicle_make:'Example',vehicle_model:'T1',generation:'G1',year_from:2022,year_to:2024,component_variant:'V1',system_name:'EBS',evidence_url:'https://example.invalid/evidence'};
const record=(overrides:Partial<DtcContent>={}):DtcContent=>({protocol:'UDS',make:'SOURCE',ecu:'ECU',code:'0001AF',title_en:'Basic title',title_ru:'Короткая подпись',detail_en:'private details',detail_ru:'private details',source_url:'https://example.invalid/private-source',source_license:'reviewed',review_state:'approved',applicability:[a0],...overrides});
test('all bounds and deterministic digest',()=>{
 const scope=parseMiniOfflineDtcScope(new URLSearchParams(query));
 const row={...record(),audience:'driver' as const,id:'x',revision:'x'};
 const pack=buildMiniOfflineDtcPack([row],scope,'account',100);
 const {version,...payload}=pack;
 assert.equal(version,digest(JSON.stringify(payload)));
 assert.notEqual(buildMiniOfflineDtcPack([row],scope,'other',100).version,version);
 assert.notEqual(buildMiniOfflineDtcPack([row],scope,'account',101).version,version);
 assert.throws(()=>buildMiniOfflineDtcPack(Array.from({length:513},(_,i)=>({...row,code:i.toString(16).toUpperCase().padStart(6,'0')})),scope,'account',100),{status:409});
 const long={...row,make:'M'.repeat(160),ecu:'E'.repeat(160),title_ru:'Ж'.repeat(160)};
 assert.throws(()=>buildMiniOfflineDtcPack(Array.from({length:512},(_,i)=>({...long,code:i.toString(16).toUpperCase().padStart(6,'0')})),scope,'account',100),{status:409});
 for(const q of [query.replace('&generation=G1',''),query.replace('V1','*'),query+'&variant=V1'])
  assert.throws(()=>parseMiniOfflineDtcScope(new URLSearchParams(q)),{status:400});
});
test('driver offline titles through real PG/HTTP independently of denied extended master route',{timeout:60000},async()=>{
 const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_OFFLINE_DTC_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED','MINI_TECHBASE_SHARED_ENABLED'];
 const old=flags.map(k=>process.env[k]);flags.forEach(k=>process.env[k]='true');
 const t=await setup();
 const key='c'.repeat(64),otherKey='d'.repeat(64),masterKey='e'.repeat(64);
 try{
 const client=await t.login('+79997623315','client'),other=await t.login('+79997623316','client'),master=await t.login('+79997623317','master');
 for(const [u,k] of [[client,key],[other,otherKey],[master,masterKey]] as const)
  await t.db.query("insert into mini_subscriptions(owner_id,account_id,expires_at,key_hash) values($1,$3,now()+interval '3 days',$2)",[u.id,digest(k),u.id]);
 const put=async(d:DtcContent,audience='driver',published=true)=>{
  const id=[d.protocol,d.make,d.ecu,d.code];
  await t.db.query('insert into diagnostic_codes(protocol,make,ecu,code,title_en,title_ru,detail_en,detail_ru,source_url,source_license,review_state) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[...id,d.title_en,d.title_ru,d.detail_en,d.detail_ru,d.source_url,d.source_license,d.review_state]);
  for(const a of d.applicability)await t.db.query('insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,generation,year_from,year_to,component_variant,system_name,evidence_url) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[a.id,...id,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url]);
  if(published)await t.db.query("insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis) values($1,$2,$3,$4,$5,$6,'test')",[...id,dtcRevision(d),audience]);
 };
 await put(record());
 await put(record({protocol:'J1939',code:'84:2',applicability:[{...a0,id:'sae'}]}));
 await put(record({make:'OTHER',title_ru:'Иной источник',applicability:[{...a0,id:'other'}]}));
 await put(record({ecu:'OTHER',title_ru:'Иной ЭБУ',applicability:[{...a0,id:'ecu-other'}]}));
 await put(record({ecu:'WrongYear',applicability:[{...a0,id:'year',year_to:2022}]}));
 await put(record({ecu:'WrongVariant',applicability:[{...a0,id:'variant',component_variant:'V2'}]}));
 await put(record({ecu:'WrongGeneration',applicability:[{...a0,id:'generation',generation:'G2'}]}));
 await put(record({ecu:'Unbounded',applicability:[{...a0,id:'unknown-year',year_to:null}]}));
 await put(record({ecu:'MasterOnly',applicability:[{...a0,id:'master'}]}),'master');
 await put(record({ecu:'Unpublished',applicability:[{...a0,id:'not-published'}]}),'driver',false);
 await put(record({protocol:'OEM',ecu:'WrongProtocol',code:'A',applicability:[{...a0,id:'oem'}]}));
 const get=async(k=key,q=query,route='/api/mini/techbase/offline-dtc')=>{
  const res=await fetch(t.base+route+'?'+q,{headers:{'x-mini-subscription-key':k}});
  return {status:res.status,body:await res.json() as any};
 };
 delete process.env.MINI_TECHBASE_OFFLINE_DTC_ENABLED;
 assert.equal((await get()).status,404);
 process.env.MINI_TECHBASE_OFFLINE_DTC_ENABLED='true';
 assert.equal((await get('')).status,403);
 assert.equal((await get(key,'code=0001AF','/api/mini/techbase/dtc')).status,403);
 const result=await get();
 assert.equal(result.status,200);
 assert.equal(result.body.accountId,client.id);
 assert.ok(result.body.expiresAt>Date.now()&&result.body.expiresAt<=Date.now()+OFFLINE_TTL_MS);
 assert.deepEqual(result.body.records.map((r:any)=>[r.protocol,r.make,r.ecu,r.code]),[['J1939','SOURCE','ECU','84:2'],['UDS','OTHER','ECU','0001AF'],['UDS','SOURCE','ECU','0001AF'],['UDS','SOURCE','OTHER','0001AF']]);
 assert.doesNotMatch(JSON.stringify(result.body),/private details|https?:|permission_basis|source_license|raw|detail/);
 const second=await get(otherKey);assert.equal(second.status,200);assert.equal(second.body.accountId,other.id);assert.notEqual(second.body.version,result.body.version);
 assert.equal((await get(key,query.replace('2023','2026'))).status,404);
 assert.equal((await get(key,query.replace('G1','G9'))).status,404);
 assert.equal((await get(key,query.replace('V1','V9'))).status,404);
 assert.equal((await get(key,query.replace('T1','T9'))).status,404);
 await t.db.query(`insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,generation,year_from,year_to,component_variant,system_name,evidence_url)
  select 'overflow-'||i,'UDS','SOURCE','ECU','0001AF','truck','Example','T1','G1',2022,2024,'V1','EBS','https://example.invalid/evidence'
  from generate_series(1,4097) i`);
 assert.equal((await get()).status,409);
 await t.db.query("delete from diagnostic_code_applicability where id like 'overflow-%'");
 await t.db.query('update mini_subscriptions set revoked_at=now() where owner_id=$1',[client.id]);
 assert.equal((await get()).status,403);
 assert.equal((await get(otherKey)).status,200);
 }finally{await t.close();flags.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
});
