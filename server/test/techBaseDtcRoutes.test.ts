import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDtcSearch, searchTechBaseDtc, registerTechBaseDtcRoutes } from '../src/http/techBaseDtcRoutes.ts';
import { Router } from '../src/http/router.ts';
import { dtcRevision,type DtcContent } from '../src/domain/sharedDtcCatalog.ts';
import type { Queryable } from '../src/db/index.ts';
const d:DtcContent={protocol:'OEM',make:'TEST',ecu:'A',code:'001',title_en:'Test only',title_ru:null,detail_en:null,detail_ru:null,source_url:'https://example.invalid',source_license:'test',review_state:'approved',applicability:[]};
test('DTC route requires login and checks audience',()=>{
  const r=new Router();registerTechBaseDtcRoutes(r,{} as Queryable);
  assert.equal(r.match('GET','/api/techbase/dtc')?.route.auth,true);
  assert.throws(()=>parseDtcSearch(new URLSearchParams('audience=master&code=001'),['driver']),{status:403});
  assert.throws(()=>parseDtcSearch(new URLSearchParams('code=001'),['insurer']),{status:403});
});
test('requires exact code or complete vehicle selection',()=>{
  for(const q of ['','make=TEST','code=1&code=2','code=1&page=0','kind=car&make=A&model=B'])
    assert.throws(()=>parseDtcSearch(new URLSearchParams(q),['driver']),{status:400});
  assert.equal(parseDtcSearch(new URLSearchParams('code=001'),['driver']).scope.code,'001');
  assert.equal(parseDtcSearch(new URLSearchParams('kind=trailer&make=A&model=B'),['driver']).scope.vehicle?.kind,'trailer');
});
test('uses bound parameters and only approved current revisions appear',async()=>{
  const calls:unknown[][]=[];
  const row={...d,applicability_id:null,content_sha256:dtcRevision(d),audience:'driver',permission_basis:'test'};
  const db={query:async(sql:string,params:unknown[])=>{calls.push([sql,params]);return [row,{...row,ecu:'B',audience:'master',content_sha256:dtcRevision({...d,ecu:'B'})},{...row,ecu:'C'}];}} as unknown as Queryable;
  const result=await searchTechBaseDtc(db,['master'],new URLSearchParams('audience=driver&code=001'));
  assert.equal(result.total,1);
  assert.equal(result.records[0].code,'001');
  assert.deepEqual(calls[0][1],['driver','001']);
});

test('validates explicit vehicle year and variant without widening code-only lookup',()=>{
  for(const q of ['code=001&year=2023','kind=truck&make=A&model=B&year=9999','kind=truck&make=A&model=B&year=2023&year=2024'])
    assert.throws(()=>parseDtcSearch(new URLSearchParams(q),['driver']),{status:400});
  assert.deepEqual(parseDtcSearch(new URLSearchParams('kind=truck&make=A&model=B&year=2023&generation=G&variant=V'),['driver']).scope.vehicle,
    {kind:'truck',make:'A',model:'B',year:2023,generation:'G',variant:'V'});
});
