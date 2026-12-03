import test from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import { dtcRevision,type DtcContent,type DtcApplicability } from '../src/domain/sharedDtcCatalog.ts';
import { parseTruckDtc,hasTruckDtcMarker,lookupTruckDtc,composeTruckDtcReply } from '../src/services/trakbotSharedDtc.ts';
import type { VehicleContext } from '../src/services/trakbot.ts';

const a:DtcApplicability={id:'synthetic',vehicle_kind:'truck',vehicle_make:'TEST',vehicle_model:'T1',generation:'G2',
  year_from:2020,year_to:2025,component_variant:'V1',system_name:'EDC',evidence_url:'https://example.invalid/evidence'};
const d:DtcContent={protocol:'J1939',make:'TEST',ecu:'EDC',code:'171:20',title_en:'Synthetic title',title_ru:'Синтетическая запись',
  detail_en:null,detail_ru:null,source_url:'https://example.invalid/manual',source_license:'test',review_state:'approved',applicability:[a]};
const context:VehicleContext={kind:'truck',make:'TEST',model:'T1',year:2022,ecu:'EDC',variant:'V1',generation:'G2'};
function joined(row:DtcContent, audience='driver'){
  return {...row,...row.applicability[0],applicability_id:row.applicability[0]?.id??null,
    content_sha256:dtcRevision(row),audience,permission_basis:'synthetic'};
}
function dbFor(rows:unknown[]){
  const calls:{sql:string;params:unknown[]}[]=[];
  const db={query:async(sql:string,params:unknown[])=>{calls.push({sql,params});return rows;}} as unknown as Queryable;
  return {db,calls};
}
test('explicit SPN/FMI parsing preserves complete pair and rejects ambiguous or invalid inputs',()=>{
  assert.equal(parseTruckDtc('Ошибка SPN 00171, FMI 20.'),'171:20');
  assert.equal(parseTruckDtc('SPN 524287 FMI 31'),'524287:31');
  assert.equal(hasTruckDtcMarker('SPN'),true);
  for(const s of ['SPN 524288 FMI 0','SPN 171 FMI 32','SPN 171 FMI 200','SPN 171 FMI 1.5','SPN 171','FMI 20','SPN 171 FMI -1','SPN 171 FMI 20 SPN 172 FMI 1','SPN 171 FMI 20 P0087','171:20'])
    assert.equal(parseTruckDtc(s),null,s);
});
test('lookup requires exact vehicle context and binds driver audience, protocol and code',async()=>{
  const {db,calls}=dbFor([joined(d)]);
  const r=await lookupTruckDtc(db,['driver'],'SPN 171 FMI 20',context);
  assert.equal(r.status,'matched');
  assert.deepEqual(calls[0].params,['driver','171:20','J1939','truck','test','t1']);
  assert.match(composeTruckDtcReply(r),/Синтетическая запись/);
  assert.match(composeTruckDtcReply(r),/example.invalid/);
});
test('incomplete or unauthorized requests do not read catalogue',async()=>{
  const {db,calls}=dbFor([joined(d)]);
  for(const ctx of [{...context,variant:undefined},{...context,year:undefined},{...context,ecu:'*'}])
    assert.equal((await lookupTruckDtc(db,['driver'],'SPN 171 FMI 20',ctx)).status,'missing_context');
  assert.equal((await lookupTruckDtc(db,['insurer'],'SPN 171 FMI 20',context)).status,'not_allowed');
  assert.equal((await lookupTruckDtc(db,['driver'],'SPN 171',context)).status,'invalid_code');
  assert.equal(calls.length,0);
});
test('mismatched model, variant, system, generation, year and kind never fall back to generic codes',async()=>{
  const {db}=dbFor([joined(d)]);
  for(const ctx of [{...context,variant:'V2'},{...context,ecu:'ABS'},{...context,model:'T2'},{...context,generation:undefined},{...context,year:2026},{...context,kind:'trailer' as const}])
    assert.equal((await lookupTruckDtc(db,['driver'],'SPN 171 FMI 20',ctx)).status,'not_found');
});
test('unverified, scoped, stale revision, master-only or wrong protocol records are withheld',async()=>{
  const rows=[joined({...d,review_state:'unverified'}),joined({...d,ecu:'SCOPE-SHA256:TEST'}),
    {...joined(d),title_ru:'changed'},joined({...d,ecu:'MASTER'},'master'),joined({...d,protocol:'OEM'})];
  for(const row of rows){
    const {db}=dbFor([row]);
    assert.equal((await lookupTruckDtc(db,['master'],'SPN 171 FMI 20',context)).status,'not_found');
  }
});
test('ambiguous matches are withheld; all unmatched responses retain safety warning',async()=>{
  const {db}=dbFor([joined(d),joined({...d,ecu:'EDC2'})]);
  const r=await lookupTruckDtc(db,['driver'],'SPN 171 FMI 20',context);
  assert.equal(r.status,'ambiguous');
  for(const status of ['ambiguous','not_found','invalid_code','missing_context','not_allowed'] as const){
    const answer=composeTruckDtcReply({status});
    assert.doesNotMatch(answer,/Синтетическая запись/);
    assert.match(answer,/не продолжайте движение/);
  }
});
