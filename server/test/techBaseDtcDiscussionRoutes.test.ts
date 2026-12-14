import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {dtcIdentity,dtcRevision,type DtcApplicability} from '../src/domain/sharedDtcCatalog.ts';

test('DTC discussion uses exact published scope, approval, deduplication and an atomic quota',async()=>{
 const pg=new URL(process.env.TEST_DATABASE_URL??'postgres://postgres@127.0.0.1:5432/traksos_test');
 assert.equal(pg.hostname,'127.0.0.1');
 assert.match(pg.pathname,/^\/traksos_test(?:_\w+)?$/,'schema reset must stay on the disposable test database');
 if(process.env.TRAKSOS_DISCUSSION_BROWSER==='1')assert.equal(pg.pathname,'/traksos_test_discussion_browser');
 const oldMode=process.env.NODE_ENV,oldFlag=process.env.TRAKSOS_DTC_DISCUSSION_FIXTURE;
 process.env.NODE_ENV='test';
 process.env.TRAKSOS_DTC_DISCUSSION_FIXTURE='1';
 const {setup,ok}=await import('./helpers.ts');
 const t=await setup();
 try{
  const catalog=async (suffix:string,audience:'driver'|'master')=>{
   const a:DtcApplicability={id:'review-thread-fixture-'+suffix,vehicle_kind:'truck',vehicle_make:'Учебный КамАЗ',vehicle_model:'Серия '+suffix,
     generation:'Пилот',year_from:2020,year_to:2025,component_variant:'Учебный ЭБУ '+suffix,system_name:'Двигатель',evidence_url:'https://example.invalid/evidence'};
   const d={protocol:'J1939',make:'Учебный производитель',ecu:'Блок '+suffix,code:'641:2',title_en:'Synthetic sample',title_ru:'Учебная ошибка',
     detail_en:null,detail_ru:null,source_url:'https://example.invalid/manual',source_license:'Synthetic fixture',review_state:'approved',applicability:[a]};
   const key=[d.protocol,d.make,d.ecu,d.code],revision=dtcRevision(d);
   await t.db.query('insert into diagnostic_codes(protocol,make,ecu,code,title_en,title_ru,detail_en,detail_ru,source_url,source_license,review_state) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
     [...key,d.title_en,d.title_ru,d.detail_en,d.detail_ru,d.source_url,d.source_license,d.review_state]);
   await t.db.query('insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,generation,year_from,year_to,component_variant,system_name,evidence_url) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
     [a.id,...key,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url]);
   await t.db.query('insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis) values($1,$2,$3,$4,$5,$6,$7)',
       [...key,revision,audience,'Synthetic fixture']);
   return {audience,code:d.code,recordId:dtcIdentity(d),revision,associationId:a.id,
     vehicle:{kind:a.vehicle_kind,make:a.vehicle_make,model:a.vehicle_model,generation:a.generation,variant:a.component_variant,year:2022}};
  };
  const alpha=await catalog('А','driver'),beta=await catalog('Б','master');
  const admin=await t.login('+79990000001'),author=await t.login('+79995553530','master'),
    second=await t.login('+79995553531','master'),reader=await t.login('+79995553532','client');
  for(const [who,name] of [[author,'Учебный мастер А'],[second,'Учебный мастер Б']] as const)
    ok(await t.api('PUT','/api/performer/profile',{name,kind:'master',specialties:['electric']},who.token));
  ok(await t.api('POST','/api/admin/performers/'+author.id+'/verify',{decision:'approved'},admin.token));
  const route='/api/techbase/dtc-discussion';
  const post=(part:string,body:unknown,token?:string)=>t.api('POST',route+part,body,token);
  const search=(s:typeof alpha,token:string,drop?:string)=>{
    const params=new URLSearchParams({audience:s.audience,code:s.code,kind:s.vehicle.kind,make:s.vehicle.make,
      model:s.vehicle.model,year:String(s.vehicle.year),generation:s.vehicle.generation,variant:s.vehicle.variant});
    if(drop)params.delete(drop);
    return t.api('GET','/api/techbase/dtc?'+params,undefined,token);
  };
  const expected={...alpha,vehicle:{...alpha.vehicle,system:'Двигатель'}};
  assert.deepEqual(ok(await search(alpha,author.token)).records[0]?.discussion,{scope:expected,canSubmit:true,canReport:true});
  assert.deepEqual(ok(await search(alpha,second.token)).records[0]?.discussion,{scope:expected,canSubmit:false,canReport:true});
  assert.deepEqual(ok(await search(alpha,reader.token)).records[0]?.discussion,{scope:expected,canSubmit:false,canReport:true});
  for(const param of ['year','variant']){
    const results=ok(await search(alpha,author.token,param)).records;
    assert.ok(results.length>0&&results.every((row:{discussion?:unknown})=>row.discussion===undefined));
  }
  assert.equal((await search(beta,reader.token)).status,403);
  const scopeDriver=alpha;
  const body='Сопоставили учебные записи о сбое связи с моментом пропуска кадра.';
  const firstKey=randomUUID(),alias=randomUUID();
  const submit=(key:string,text:string,token=author.token,scope=alpha)=>post('/submit',{scope,requestId:key,body:text},token);
  assert.equal((await post('/read',{scope:alpha})).status,401);
  assert.equal((await post('/read',{scope:beta},reader.token)).status,404);
  assert.equal((await submit(randomUUID(),body,second.token)).status,403);
  assert.equal((await submit(randomUUID(),body,author.token,{...alpha,revision:'a'.repeat(64)})).status,404);
  const [a,b]=await Promise.all([submit(firstKey,body),submit(firstKey,body)]);
  const saved=ok(a);
  assert.deepEqual(ok(b),saved);
  assert.equal(saved.receipt,'received');
  assert.deepEqual(ok(await submit(alias,body)),saved);
  assert.equal((await submit(alias,'Совсем другой учебный комментарий для проверки.',author.token)).status,409);
  assert.deepEqual(ok(await post('/read',{scope:scopeDriver},reader.token)).items,[]);
  assert.equal((await post('/moderation',{scope:alpha},author.token)).status,403);
  assert.deepEqual(ok(await post('/moderation',{scope:beta},admin.token)).items,[]);
  const queue=ok(await post('/moderation',{scope:alpha},admin.token)).items;
  assert.equal(queue.length,1);assert.equal(queue[0].state,'pending');
  const decision=(scope:typeof alpha,kind:string)=>post('/moderation/'+saved.id+'/decision',{scope,decision:kind,note:'Сверено на учебных данных'},admin.token);
  const report=(scope:typeof alpha,token?:string,reason='incorrect')=>post('/'+saved.id+'/report',{scope,reason},token);
  assert.equal((await report(alpha,reader.token)).status,404,'pending comment cannot be reported');
  assert.equal((await decision(beta,'approved')).status,404);
  assert.equal(ok(await decision(alpha,'approved')).state,'approved');
  for(const [token,scope] of [[author.token,alpha],[second.token,alpha],[reader.token,scopeDriver]] as const){
    const row=ok(await post('/read',{scope},token)).items[0];
    assert.equal(row.body,body);assert.equal(row.id,saved.id);
    assert.deepEqual(Object.keys(row).sort(),['body','created_at','id']);
  }
  assert.deepEqual(ok(await post('/read',{scope:beta},second.token)).items,[]);
  if(process.env.TRAKSOS_DISCUSSION_BROWSER==='1'){
   const browserFixture='../../e2e/techbase-discussion-real-db-20261214.mjs';
   const {assertDiscussionInBrowser}=await import(browserFixture);
   await assertDiscussionInBrowser(t,reader,expected,beta,body);
  }
  assert.equal((await report(alpha)).status,401);
  assert.equal((await report(beta,second.token)).status,404,'other vehicle cannot report the same comment id');
  assert.equal((await report(alpha,reader.token,'arbitrary explanation')).status,400);
  const receipts=await Promise.all([report(alpha,reader.token),report(alpha,reader.token,'spam')]);
  for(const receipt of receipts)assert.deepEqual(ok(receipt),{receipt:'received'});
  assert.deepEqual(ok(await report(alpha,second.token,'unsafe')),{receipt:'received'});
  const reviewed=ok(await post('/moderation',{scope:alpha},admin.token)).items[0];
  assert.equal(reviewed.report_count,2);assert.equal(reviewed.state,'approved');
  assert.deepEqual(Object.keys(reviewed).sort(),['body','created_at','id','report_count','state']);
  assert.deepEqual(Object.keys(ok(await post('/read',{scope:alpha},reader.token)).items[0]).sort(),['body','created_at','id']);
  // One publication row per catalog code. A legitimate editorial audience
  // change retains its discussion, but former readers lose access at once.
  const row=await t.db.one<{id:string}>("update diagnostic_code_publication set audience='master' where ecu='Блок А' and code=$1 returning code as id",[alpha.code]);
  assert.equal(row?.id,alpha.code);
  assert.equal((await post('/read',{scope:alpha},reader.token)).status,404);
  assert.equal(ok(await post('/read',{scope:{...alpha,audience:'master'}},second.token)).items[0]?.id,saved.id);
  await t.db.query("update diagnostic_code_publication set audience='driver' where ecu='Блок А' and code=$1",[alpha.code]);
  assert.equal(ok(await decision(alpha,'hidden')).state,'hidden');
  assert.equal((await report(alpha,reader.token)).status,404);
  assert.deepEqual(ok(await post('/read',{scope:scopeDriver},reader.token)).items,[]);
  assert.equal((await decision(alpha,'approved')).status,404);
  const added=await Promise.all(Array.from({length:6},(_,i)=>submit(randomUUID(),'Учебное наблюдение по другой реакции системы, вариант '+i)));
  assert.deepEqual(added.map(x=>x.status).sort(),[200,200,200,200,429,429]);
  assert.deepEqual(ok(await submit(firstKey,body)),saved,'a retry still works at the quota ceiling; it does not republish a hidden comment');
  assert.equal((await t.db.one<{count:number}>('select count(*)::int as count from technical_dtc_discussion_comments'))?.count,5);
 }finally{
  await t.close();
  if(oldMode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldMode;
  if(oldFlag===undefined)delete process.env.TRAKSOS_DTC_DISCUSSION_FIXTURE;else process.env.TRAKSOS_DTC_DISCUSSION_FIXTURE=oldFlag;
 }
});
