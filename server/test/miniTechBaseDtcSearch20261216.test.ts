import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setup} from './helpers.ts';
import {dtcRevision,type DtcContent} from '../src/domain/sharedDtcCatalog.ts';
import {parseDtcSearch} from '../src/http/techBaseDtcRoutes.ts';

test('SPN and FMI are bounded typed inputs, never mixed with an exact code',()=>{
 const parse=(q:string)=>parseDtcSearch(new URLSearchParams(q),['master']).scope;
 assert.deepEqual(parse('spn=000084&fmi=02'),{audience:'driver',j1939Spn:84,code:'84:2'});
 assert.deepEqual(parse('protocol=J1939&code=84:2'),{audience:'driver',j1939Spn:84,code:'84:2'});
 assert.deepEqual(parse('spn=0&fmi=0'),{audience:'driver',j1939Spn:0,code:'0:0'});
 for(const q of ['spn=524288','spn=84&fmi=32','fmi=2','spn=84&spn=85','spn=84&code=84','spn=+84&fmi=2x','protocol=J1939&code=P0299','protocol=J1939&code=84:32','protocol=OEM&code=84:2'])
  assert.throws(()=>parse(q),{status:400});
});
test('real Mini and web routes share published PostgreSQL codes without protocol, year or role spill',{timeout:60000},async()=>{
 const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED','MINI_TECHBASE_SHARED_ENABLED'];
 const old=flags.map(k=>process.env[k]);flags.forEach(k=>process.env[k]='true');
 const t=await setup();
 const key='c'.repeat(64), keyClient='d'.repeat(64);
 const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
 const route='/api/mini/techbase/dtc';
 const qScope='kind=truck&make=Example&model=T1&year=2023';
 try{
  const owner=await t.login('+79997623305','master'),client=await t.login('+79997623306','client');
  for(const [u,k] of [[owner,key],[client,keyClient]] as const)
   await t.db.query('insert into mini_subscriptions(owner_id,account_id,expires_at,key_hash) values($1,$3,now()+interval \'1 hour\',$2)',[u.id,digest(k),u.id]);
  const put=async(protocol:string,ecu:string,code:string,year:number,audience='master',publish=true)=>{
   const a={id:ecu+'-model',vehicle_kind:'truck' as const,vehicle_make:'Example',vehicle_model:'T1',
    generation:'',year_from:year,year_to:year,component_variant:'',system_name:'EBS',evidence_url:'https://example.invalid/evidence'};
   const d:DtcContent={protocol,make:'EXAMPLE',ecu,code,title_en:'Example '+ecu,title_ru:null,
    detail_en:'This is not a candidate payload',detail_ru:null,source_url:'https://example.invalid/private-source',
    source_license:'test',review_state:'approved',applicability:[a]};
   const id=[d.protocol,d.make,d.ecu,d.code];
   await t.db.query(`insert into diagnostic_codes(protocol,make,ecu,code,title_en,detail_en,source_url,source_license,review_state)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[...id,d.title_en,d.detail_en,d.source_url,d.source_license,d.review_state]);
   await t.db.query(`insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,year_from,year_to,system_name,evidence_url)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[a.id,...id,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.year_from,a.year_to,a.system_name,a.evidence_url]);
   if(publish)await t.db.query(`insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis)
    values($1,$2,$3,$4,$5,$6,'test')`,[...id,dtcRevision(d),audience]);
  };
  await put('J1939','A','84:2',2023);
  await put('J1939','B','84:9',2024);
  await put('OEM','C','84:2',2023);
  await put('OBD2','','P0299',2023);
  await put('J1939','D','840:2',2023);
  await put('J1939','E','84:3',2023,'driver');
  await put('J1939','F','84:4',2023,'master',false);
  const mini=async(query:string,credential=key)=>{
   const res=await fetch(t.base+route+'?'+query,{headers:{'x-mini-subscription-key':credential}});
   return {status:res.status,body:await res.json() as any};
  };
  const J=(payload:any)=>payload.records.map((r:any)=>r.ecu).sort();
  const spn=await mini('spn=84');
  assert.equal(spn.status,200);assert.deepEqual(J(spn.body),['A','B']);
  const web=await t.api('GET','/api/techbase/dtc?audience=master&spn=84',undefined,owner.token);
  assert.equal(web.status,200);assert.deepEqual(J(web.body),J(spn.body));
  const pair=await t.api('GET','/api/techbase/dtc?audience=master&code=84:2&protocol=J1939',undefined,owner.token);
  assert.equal(pair.status,200);assert.deepEqual(J(pair.body),['A']);
  assert.deepEqual(J((await mini('spn=84&fmi=02')).body),['A']);
  assert.deepEqual(J((await mini('code=84:2')).body),['A','C']);
  assert.deepEqual(J((await mini('code=P0299')).body),['']);
  assert.deepEqual(J((await mini('spn=84&'+qScope)).body),['A']);
  assert.deepEqual(J((await mini('spn=84&'+qScope.replace('2023','2022'))).body),[]);
  assert.doesNotMatch(JSON.stringify(spn.body),/https?:|permission_basis|private-source|candidate payload|source_license/);
  assert.equal((await mini('spn=84&fmi=32')).status,400);
  assert.equal((await mini('audience=driver&spn=84')).status,400);
  assert.equal((await mini('spn=84',keyClient)).status,403);
  await t.db.query('update mini_subscriptions set revoked_at=now() where owner_id=$1',[owner.id]);
  assert.equal((await mini('spn=84')).status,403);
 }finally{
  await t.close();flags.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});
 }
});
