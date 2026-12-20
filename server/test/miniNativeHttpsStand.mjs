import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import https from 'node:https';
import {once} from 'node:events';

const db=new URL(process.env.TEST_DATABASE_URL??'https://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(db.protocol,'postgres:');
assert.equal(db.hostname,'127.0.0.1');
assert.equal(db.pathname,'/traksos_mini_native_stand'); // helpers reset the schema
const work=process.env.QA_MINI_NATIVE_DIR;
assert.ok(work);
const {setup}=await import('./helpers.ts');
const {dtcIdentity,dtcRevision}=await import('../src/domain/sharedDtcCatalog.ts');
const {TECHBASE_CATALOG}=await import('../src/domain/techbase.ts');
const t=await setup();
let server;
try{
 const issue=async(phone,role)=>{
  const user=await t.login(phone,role);
  const raw=randomBytes(32).toString('hex');
  await t.db.query('insert into mini_subscriptions(owner_id,account_id,expires_at,key_hash) values ($1,$2,$3,$4)',
   [user.id,randomUUID(),new Date(Date.now()+3600000),createHash('sha256').update(raw).digest('hex')]);
  return raw;
 };
 const master=await issue('+79995553530','master');
 const driver=await issue('+79995553531','client');
 const full='/api/mini/techbase/materials/';
 const ids=['a5-tcm','y900-positioner','b505-oil-temperature'].map(k=>'mercedes-actros-mp4-powershift-'+k);
 const get=(route,key)=>fetch(t.base+route,{headers:{'x-mini-subscription-key':key}});
 for(const id of ids){
  const res=await get(full+id+'/r1',master);
  assert.equal(res.status,200,id);
  const m=(await res.json()).material;
  assert.equal(m.id,id);assert.equal(m.version,'r1');assert.equal(m.illustratedMaterial?.notes?Object.keys(m.illustratedMaterial.notes).length:0,4);
  const svg=await get(full+id+'/r1/illustration',master);
  assert.equal(svg.status,200,id);
  assert.match(JSON.stringify(await svg.json()),/<svg/i);
 }
 const noCode='/api/mini/techbase/orientations?make=Iveco&model=Eurocargo%20Euro%20VI';
 const choices=await get(noCode,master);assert.equal(choices.status,200);
 assert.equal((await choices.json()).items.length,8);
 assert.equal((await get(noCode,driver)).status,403);
 assert.equal((await get(full+'iveco-eurocargo-euro6-61071/r1/illustration',master)).status,200);
 const volvo='/api/mini/techbase/orientations?make=Volvo&model=';
 const volvoIndex=await get(volvo+'Volvo%20FH4',master);
 assert.equal(volvoIndex.status,200);
 const volvoItems=(await volvoIndex.json()).items;
 assert.equal(volvoItems.length,81);
 assert.equal(new Set(volvoItems.map(item=>item.system)).size,13);
 assert.equal(volvoItems.filter(item=>item.system==='Опрокидывание кабины').length,5);
 assert.equal((await get(volvo+'Volvo%20FH4',driver)).status,403);
 assert.deepEqual((await (await get(volvo+'FH3',master)).json()).items,[]);
 const volvoFuse='volvo-fh4-aux-ka-f45';
 const volvoMaterial=await get(full+volvoFuse+'/r1',master);
 assert.equal(volvoMaterial.status,200);
 const fuse=(await volvoMaterial.json()).material;
 assert.equal(fuse.id,volvoFuse);
 assert.ok(fuse.materialParameters?.rows.some(row=>row.value==='30'&&row.unit==='А'));
 const volvoFigure=await get(full+volvoFuse+'/r1/illustration',master);
 assert.equal(volvoFigure.status,200);
 assert.match((await volvoFigure.json()).svg[0],/data-volvo-fh4-aux="volvo-fh4-aux-ka-f45"/);
 const fordLine='/api/mini/techbase/orientations?make=Ford%20Trucks&model=';
 const fordLineIndex=await get(fordLine+'F-LINE',master);assert.equal(fordLineIndex.status,200);
 const fordLineChoices=(await fordLineIndex.json()).items;
 assert.equal(fordLineChoices.length,44);
 assert.equal(fordLineChoices.filter(x=>x.system==='Малый блок предохранителей').length,3);
 assert.equal(fordLineChoices.filter(x=>x.system==='Большой блок предохранителей').length,41);
 assert.deepEqual((await (await get(fordLine+'F-LINE%209L',master)).json()).items,[]);
 for(const [id,board,amps] of [
  ['ford-fline-electrical-wiper-motor','small','20'],
  ['ford-fline-electrical-air-conditioner-control','large','5'],
 ]){
  const res=await get(full+id+'/r1',master);assert.equal(res.status,200);
  const x=(await res.json()).material;
  assert.equal(x.id,id);assert.ok(x.materialParameters?.rows.some(row=>row.label==='F19'&&row.value===amps&&row.unit==='А'));
  const picture=await get(full+id+'/r1/illustration',master);assert.equal(picture.status,200);
  assert.ok((await picture.json()).svg[0].includes('data-fline-board="'+board+'"'));
 }
 const maz='/api/mini/techbase/orientations?make='+encodeURIComponent('МАЗ')+'&model=';
 const mazRef='maz-5440-s-battery-pair';
 for(const model of ['5440С5','5440С9']){
  const index=await get(maz+encodeURIComponent(model),master);
  assert.equal(index.status,200);
  const items=(await index.json()).items;
  assert.equal(items.length,22);
  assert.deepEqual(items.filter(x=>x.id===mazRef),[{
   id:mazRef,version:'r1',title:'МАЗ-5440С5/С9 · Стартерные батареи в контейнере',system:'АКБ и выключатель питания'
  }]);
 }
 for(const model of ['5440В9','5440С5-9999-000']){
  const index=await get(maz+encodeURIComponent(model),master);
  assert.equal(index.status,200);
  assert.deepEqual((await index.json()).items,[]);
 }
 assert.equal((await get(maz+encodeURIComponent('5440С5'),driver)).status,403);
 const mazDetail=full+mazRef+'/r1';
 const mazMaterial=await get(mazDetail,master);
 assert.equal(mazMaterial.status,200);
 const mazBody=(await mazMaterial.json()).material;
 assert.equal(mazBody.id,mazRef);
 assert.equal(mazBody.version,'r1');
 const mazFigure=await get(mazDetail+'/illustration',master);
 assert.equal(mazFigure.status,200);
 assert.equal((await mazFigure.json()).svg.filter(s=>s.includes('data-maz-s-battery=')).length,1);
 for(const route of [mazDetail,mazDetail+'/illustration'])
  assert.equal((await get(route,driver)).status,403);
 for(const route of [mazDetail,mazDetail+'/illustration'])
  assert.equal((await get(route.replace('/r1','/r2'),master)).status,404);
 console.log('PASS MAZ fixture: two exact model lists, two empty neighbours, exact r1/SVG and role/version guards');
 assert.equal((await get('/api/mini/subscription',master)).status,200);
 assert.equal((await get('/api/mini/subscription',driver)).status,200);
 assert.equal((await get(full+ids[0]+'/r1',driver)).status,403);
 assert.equal((await get(full+ids[0]+'/r2',master)).status,404);
 const structure='/api/mini/techbase/structure';
 const dtc='/api/mini/techbase/dtc';
 const pair='spn=524286&fmi=17';
 // Unique synthetic interpretations only in the disposable database. Identical
 // OEM text must not enter the typed J1939 result.
 for(const protocol of ['J1939','OEM']){
  const make='NATIVE-QA',ecu=protocol==='J1939'?'TESTPAIR':'TESTOEM',code='524286:17';
  const d={protocol,make,ecu,code,title_en:'Synthetic exact catalog code',title_ru:'Учебный код '+ecu,detail_en:null,detail_ru:null,
   source_url:'https://example.invalid/fixture-only',source_license:'Synthetic fixture',review_state:'approved',applicability:[]};
  const key=[protocol,make,ecu,code];
  await t.db.query(`insert into diagnostic_codes(protocol,make,ecu,code,title_en,title_ru,source_url,source_license,review_state)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[...key,d.title_en,d.title_ru,d.source_url,d.source_license,d.review_state]);
  await t.db.query(`insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis)
    values($1,$2,$3,$4,$5,'master','test')`,[...key,dtcRevision(d)]);
 }
 const structureCheck=await get(structure,master);assert.equal(structureCheck.status,200);
 const catalog=await structureCheck.json();
 const door=catalog.placements.find(p=>p.ref.id==='actros-door-dtc-a16-40f0e3'&&p.ref.version==='r1');
 assert.ok(door?.title.includes('40F0E3'));
 await writeFile(work+'/scene.json',JSON.stringify({doorTitle:door.title}),{mode:0o600,flag:'wx'});
 assert.equal((await get(structure,driver)).status,403);
 const typed=await get(dtc+'?'+pair,master);assert.equal(typed.status,200);
 assert.deepEqual((await typed.json()).records.map(row=>row.ecu),['TESTPAIR']);
 assert.equal((await get(dtc+'?'+pair,driver)).status,403);
 const offline='/api/mini/techbase/offline-dtc';
 const fixtureScope={kind:'truck',make:'Native QA',model:'T1',year:'2013',variant:'V1',generation:'G1'};
 const selector=new URLSearchParams(fixtureScope);
 const fixtureId='qa-native-offline-package-card';
 for(const audience of ['driver','master']){
  const a={id:'qa-native-pack-'+audience,vehicle_kind:fixtureScope.kind,vehicle_make:fixtureScope.make,
   vehicle_model:fixtureScope.model,generation:fixtureScope.generation,year_from:2013,year_to:2013,
   component_variant:fixtureScope.variant,system_name:'QA System',evidence_url:'https://example.invalid/synthetic'};
  const d={protocol:'UDS',make:'NATIVE-QA-'+audience.toUpperCase(),ecu:'QAECU',code:'0001AF',
   title_en:'Synthetic package label',title_ru:'Стендовая краткая подпись',detail_en:null,detail_ru:null,
   source_url:'https://example.invalid/synthetic',source_license:'Synthetic fixture',review_state:'approved',applicability:[a]};
  const key=[d.protocol,d.make,d.ecu,d.code];
  await t.db.query(`insert into diagnostic_codes(protocol,make,ecu,code,title_en,title_ru,source_url,source_license,review_state)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[...key,d.title_en,d.title_ru,d.source_url,d.source_license,d.review_state]);
  await t.db.query(`insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,generation,year_from,year_to,component_variant,system_name,evidence_url)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,[a.id,...key,a.vehicle_kind,a.vehicle_make,a.vehicle_model,
    a.generation,a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url]);
  await t.db.query(`insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis)
    values($1,$2,$3,$4,$5,$6,'Synthetic fixture')`,[...key,dtcRevision(d),audience]);
  if(audience==='master')TECHBASE_CATALOG.push({id:fixtureId,title:'Стендовая подробная карточка',audience,kind:'truck',
   vehicleMake:a.vehicle_make,models:[a.vehicle_model],modelYearFrom:2013,modelYearTo:2013,componentMake:null,
   system:a.system_name,type:'wiring',language:'RU',source:'Synthetic fixture',url:'https://example.invalid/',
   access:'open',applicability:'model',warning:'Только стенд.',reviewedOn:'2026-12-20',
   illustratedMaterial:{status:'approved',version:'r1',caption:'Только стенд.',path:['Узел А','Линия','Узел Б'],
    notes:{purpose:'QA master-only note',placement:'Стенд',signal:'Стенд',checks:'Стенд'},
    relatedDtc:[{recordId:dtcIdentity(d),recordRevision:dtcRevision(d),applicabilityId:a.id}]}});
 }
 const logs=[];
 server=https.createServer({key:await readFile(work+'/leaf.key'),cert:await readFile(work+'/leaf.crt')},async(req,res)=>{
  const url=new URL(req.url??'/','https://127.0.0.1');
  const route=url.pathname;
  if(req.method!=='GET'||(!['/api/mini/subscription','/api/mini/techbase/fault','/api/mini/techbase/orientations',structure,dtc,offline].includes(route)&&
   !/^\/api\/mini\/techbase\/materials\/[a-z\d-]+\/r[1-9]\d*(?:\/illustration)?$/.test(route))){res.writeHead(404).end();return}
  try{
   const key=req.headers['x-mini-subscription-key']??'';
   let syntheticRevocation=false;
   if(process.env.GITHUB_HEAD_REF==='dot/mini-offline-lifecycle-acceptance'&&route===offline&&key===master){
    // Runner-local one-use trigger. No HTTP mutation route or client-supplied identity.
    const control=work+'/revoke-offline-qa.once';
    let instruction;
    try{instruction=await readFile(control,'utf8')}catch(error){if(error.code!=='ENOENT')throw error}
    if(instruction!==undefined){
     assert.equal(instruction,'expire-synthetic-master');
     await unlink(control);
     const changed=await t.db.query('update mini_subscriptions set expires_at=$1 where key_hash=$2 returning 1',
      [new Date(0),createHash('sha256').update(master).digest('hex')]);
     assert.equal(changed.length,1);
     syntheticRevocation=true;
    }
   }
   const next=await get(route+url.search,key);
   const contextScroll=route===dtc&&url.searchParams.get('code')==='QA-SCROLL-R1';
   logs.push({route,status:next.status,role:key===master?'master':key===driver?'driver':'other',
    ...(syntheticRevocation?{syntheticRevocation:true}:{}),
    ...(route===dtc?{exactSyntheticPair:url.searchParams.get('spn')==='524286'&&url.searchParams.get('fmi')==='17',contextScroll}:{})});
   await writeFile(work+'/requests.json',JSON.stringify(logs));
   res.writeHead(next.status,{'content-type':next.headers.get('content-type')??'application/json','cache-control':'no-store'});
   if(contextScroll&&next.ok&&key===master){
    // UI-only scroll probe on the authorized disposable HTTPS fixture. Never seed this
    // list into the catalog. Choosing the actual A16 r1 still performs a real read.
    const real=await next.json();
    const records=Array.from({length:14},(_,i)=>({protocol:'OEM',make:'NATIVE-QA',ecu:'SCROLL-'+i,code:'QA-SCROLL-R1',
      title:'Учебный вариант '+i,materials:i===13?[{id:door.ref.id,version:door.ref.version,label:'Учебная ссылка на A16 r1'}]:[]}));
    res.end(JSON.stringify({...real,page:1,hasMore:false,total:records.length,records}));
   }else res.end(Buffer.from(await next.arrayBuffer()));
  }catch{res.writeHead(502).end();}
 });
 server.listen(18443,'127.0.0.1');await once(server,'listening');
 // Exercise the actual authenticated HTTP entrypoints through the runner's TLS proxy.
 const ca=await readFile(work+'/ca.crt');
 const tlsGet=(path,key)=>new Promise((resolve,reject)=>{
  const req=https.get('https://127.0.0.1:18443'+path,{ca,headers:{'x-mini-subscription-key':key}},res=>{
   const parts=[];
   res.on('data',part=>parts.push(part));res.on('error',reject);
   res.on('end',()=>{try{resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(parts).toString('utf8'))});}catch(err){reject(err);}});
  });
  req.on('error',reject);req.setTimeout(10000,()=>req.destroy(new Error('TLS acceptance timed out')));
 });
 for(const key of [master,driver]){
  const pack=await tlsGet(offline+'?'+selector,key);
  assert.equal(pack.status,200);
  const {schema,scope,records,version}=pack.body;
  assert.equal(schema,1);assert.deepEqual(scope,{...fixtureScope,year:2013});
  assert.deepEqual(records,[{protocol:'UDS',make:'NATIVE-QA-DRIVER',ecu:'QAECU',code:'0001AF',title:'Стендовая краткая подпись'}]);
  assert.equal(version,createHash('sha256').update(JSON.stringify({schema,scope,records})).digest('hex'));
  assert.doesNotMatch(JSON.stringify(pack.body),/QA master-only note|https:\/\//);
 }
 assert.equal((await tlsGet(offline+'?'+selector,'')).status,403);
 assert.equal((await tlsGet(offline+'?'+new URLSearchParams({...fixtureScope,variant:'V2'}),driver)).status,404);
 assert.equal((await tlsGet(offline+'?'+selector+'&variant=V1',master)).status,400);
 const scopedCode=dtc+'?'+selector+'&code=0001AF';
 const exact=await tlsGet(scopedCode,master);assert.equal(exact.status,200);
 assert.deepEqual(exact.body.records.map(row=>row.materials.map(m=>[m.id,m.version])),[[[fixtureId,'r1']]]);
 const rich=await tlsGet(full+fixtureId+'/r1',master);assert.equal(rich.status,200);
 assert.equal(rich.body.material.illustratedMaterial.notes.purpose,'QA master-only note');
 assert.equal((await tlsGet(full+fixtureId+'/r1',driver)).status,403);
 console.log('PASS HTTPS: exact package scope and version; separate master card and driver denial');
 await writeFile(work+'/keys.json',JSON.stringify({master,driver}),{mode:0o600,flag:'wx'});
 console.log('READY: disposable PostgreSQL, exact materials and TLS listener');
 await Promise.race([once(process,'SIGTERM'),once(process,'SIGINT')]);
}finally{
 if(server?.listening)await new Promise(resolve=>server.close(resolve));
 await t.close();
}
