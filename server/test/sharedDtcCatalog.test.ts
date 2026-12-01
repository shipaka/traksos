import test from 'node:test';
import assert from 'node:assert/strict';
import { dtcIdentity, dtcRevision, publishedDtc, matchesVehicle, vehicleDtc, buildDriverDtcSnapshot, readPublishedDtc, type DtcContent, type DtcApplicability } from '../src/domain/sharedDtcCatalog.ts';
import type { Queryable } from '../src/db/index.ts';
const a: DtcApplicability={id:'a',vehicle_kind:'truck',vehicle_make:'Example',vehicle_model:'T',generation:'G2',year_from:2020,year_to:2025,component_variant:'A1',system_name:'EBS',evidence_url:'https://example.invalid/evidence'};
const d: DtcContent={protocol:'OEM',make:'Example ECU',ecu:'A1',code:'001',title_en:'Test only',title_ru:'Тест',detail_en:null,detail_ru:null,source_url:'https://example.invalid/source',source_license:'test-only',review_state:'approved',applicability:[a]};
const approval={content_sha256:dtcRevision(d),audience:'driver' as const,permission_basis:'synthetic test'};
test('identity preserves ECU and protocol and leading zeroes',()=>{
  assert.notEqual(dtcIdentity(d),dtcIdentity({...d,ecu:'B'}));
  assert.notEqual(dtcIdentity(d),dtcIdentity({...d,protocol:'UDS'}));
  assert.notEqual(dtcIdentity(d),dtcIdentity({...d,code:'1'}));
});
test('candidate, changed description or applicability and unauthorized roles do not publish',()=>{
  assert.ok(publishedDtc(d,approval,['driver']));
  assert.equal(publishedDtc({...d,review_state:'candidate'},approval,['driver']),null);
  assert.equal(publishedDtc({...d,title_ru:'Изменено'},approval,['driver']),null);
  assert.equal(publishedDtc({...d,applicability:[]},approval,['driver']),null);
  assert.equal(publishedDtc(d,approval,['insurer']),null);
  assert.equal(publishedDtc(d,{...approval,audience:'master'},['driver']),null);
  assert.equal(publishedDtc(d,{...approval,permission_basis:''},['master']),null);
});
test('applicability digest is deterministic',()=>{
  const b={...a,id:'b'};
  assert.equal(dtcRevision({...d,applicability:[a,b]}),dtcRevision({...d,applicability:[b,a]}));
});
test('vehicle applicability requires evidence and known constrained context',()=>{
  const v={kind:'truck' as const,make:'Example',model:'T',generation:'G2',variant:'A1',year:2022};
  assert.ok(matchesVehicle(a,v));
  assert.ok(!matchesVehicle(a,{...v,variant:undefined}));
  assert.ok(!matchesVehicle(a,{...v,year:2018}));
  assert.ok(!matchesVehicle({...a,evidence_url:''},v));
  assert.ok(!matchesVehicle({...a,year_to:null},v));
  assert.equal(vehicleDtc([publishedDtc(d,approval,['driver'])!],v).length,1);
});
test('offline export excludes master records and is deterministic',()=>{
  const driver=publishedDtc(d,approval,['master'])!;
  const master=publishedDtc(d,{...approval,audience:'master'},['master'])!;
  const s=buildDriverDtcSnapshot([master,driver]);
  assert.equal(s.sha256,buildDriverDtcSnapshot([driver]).sha256);
  assert.equal(JSON.parse(s.payload).records.length,1);
  assert.equal(JSON.parse(s.payload).records[0].revision,driver.revision);
});
test('database projection preserves a single code across multiple model associations',async()=>{
  const row={...d,...approval,...a,applicability_id:a.id};
  const db={query:async()=>[row,{...row,applicability_id:'b',vehicle_model:'Other'}]} as unknown as Queryable;
  const content={...d,applicability:[a,{...a,id:'b',vehicle_model:'Other'}]};
  const digest=dtcRevision(content);
  const approvedDb={query:async()=>[ {...row,content_sha256:digest},{...row,applicability_id:'b',vehicle_model:'Other',content_sha256:digest} ]} as unknown as Queryable;
  assert.equal((await readPublishedDtc(db,['driver'])).length,0);
  const records=await readPublishedDtc(approvedDb,['driver']);
  assert.equal(records.length,1);
  assert.equal(records[0].applicability.length,2);
});
