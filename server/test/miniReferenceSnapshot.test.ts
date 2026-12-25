import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseMiniReferenceSnapshot, parseMiniResearchExport, MINI_REFERENCE_MAX_BYTES, MINI_RESEARCH_EXPORT_MAX_BYTES, createMiniReferenceIndex, partitionMiniResearchExport } from '../src/domain/miniReferenceSnapshot.ts';

const row={family:'auxiliary:CARRIER_ADVANCE_REV_D',format:'display_alarm',code:'00068',
  description:'Пример "A" \\ путь\nстрока',source:'https://example.com/ref',scope:'Только пример'};
const other={...row,family:'auxiliary:CARRIER_APX_REV_D',description:'Другая расшифровка'};
const encode=(rows:unknown[], extra:Record<string,unknown>={})=>Buffer.from(JSON.stringify({
  schema:1,publication:'research_only',rowCount:rows.length,rows,...extra,
})+'\n','utf8');

test('staging import retains exact family/code, provenance, UTF-8 and leading zero',()=>{
  const bytes=encode([row,other]);
  const sha=createHash('sha256').update(bytes).digest('hex');
  const result=parseMiniReferenceSnapshot(bytes,sha);
  assert.equal(result.rowCount,2);
  assert.equal(result.sha256,sha);
  assert.ok(Object.isFrozen(result.rows[0]));
  const index=createMiniReferenceIndex(result);
  assert.deepEqual(index.lookup(row.family,row.format,row.code),row);
  assert.deepEqual(index.lookup(other.family,other.format,other.code),other);
  assert.equal(index.lookup(row.family,row.format,'68'),undefined);
  assert.equal(index.lookup(row.family,'literal',row.code),undefined);
});
test('reject duplicate keys, invalid schema, publication status, counts and order',()=>{
  for(const bytes of [
    encode([row,{...row,description:'different'}]),
    encode([other,row]), encode([]), encode([row],{rowCount:2}),
    encode([row],{schema:2}),encode([row],{publication:'approved'}),
    encode([row],{userId:'not allowed'}),
  ]) assert.throws(()=>parseMiniReferenceSnapshot(bytes));
});
test('reject invalid format, provenance, malformed text and wrong digest',()=>{
  for(const item of [
    {...row,source:'http://example.com'}, {...row,source:'https://u:p@example.com'},
    {...row,format:'unknown'}, {...row,family:'unscoped'}, {...row,code:' 00068'},
    {...row,code:'00\n068'}, {...row,scope:''}, {...row,secret:'not allowed'},
  ]) assert.throws(()=>parseMiniReferenceSnapshot(encode([item])));
  assert.throws(()=>parseMiniReferenceSnapshot(encode([row]),'0'.repeat(64)),/checksum/);
  assert.throws(()=>parseMiniReferenceSnapshot(Uint8Array.from([0xff])));
});

test('legacy trailer independent fields never become combined DTCs',()=>{
  const component={...row,family:'trailer:WABCO_D',format:'display_component_only',code:'001'};
  const type={...component,format:'display_fault_type_only',code:'07'};
  const index=createMiniReferenceIndex(parseMiniReferenceSnapshot(encode([component,type])));
  assert.deepEqual(index.lookup(component.family,component.format,'001'),component);
  assert.deepEqual(index.lookup(type.family,type.format,'07'),type);
  assert.equal(index.lookup(component.family,'display_reference','001/07'),undefined);
});

const repair={scope:'Точная редакция',location:'Датчик',checks:['Сверить руководство'],
  measurements:['1500–2500 Ом'],wiring:'Контакты только выбранного исполнения',originalPageReviewed:true,
  materials:[{title:'Оригинальная схема',url:'https://example.com/manual.pdf#page=20'}]};
test('schema 2 preserves structured repair and null gaps without conflating family',()=>{
  const bytes=encode([{...row,repair},{...other,repair:null}],{schema:2});
  const result=parseMiniReferenceSnapshot(bytes);
  const index=createMiniReferenceIndex(result);
  assert.equal(result.schema,2);
  assert.deepEqual(index.lookup(row.family,row.format,row.code)?.repair,repair);
  assert.equal(index.lookup(other.family,other.format,other.code)?.repair,null);
  assert.ok(Object.isFrozen(result.rows[0].repair?.materials));
  assert.ok(Object.isFrozen(result.rows[0].repair?.checks));
  assert.ok(Object.isFrozen(result.rows[0].repair?.materials[0]));
});
test('schema 2 rejects incomplete or unsafe repair objects and partial references',()=>{
  for(const bad of [
    {...repair,originalPageReviewed:'yes'}, {...repair,checks:[]},
    {...repair,measurements:Array(33).fill('x')}, {...repair,wiring:42},
    {...repair,materials:[{title:'x',url:'http://example.com'}]},
    {...repair,materials:[repair.materials[0],repair.materials[0]]},
    {...repair,secret:'not allowed'},
  ]) assert.throws(()=>parseMiniReferenceSnapshot(encode([{...row,repair:bad}],{schema:2})));
  for(const format of ['display_component_only','display_fault_type_only','display_reference_partial','spn_component_only','observed_report_mid_code','observed_autocom_report_code']){
    assert.throws(()=>parseMiniReferenceSnapshot(encode([{...row,format,repair}],{schema:2})),/partial/);
  }
  assert.throws(()=>parseMiniReferenceSnapshot(encode([{...row,repair}],{schema:1})));
  assert.throws(()=>parseMiniReferenceSnapshot(encode([row],{schema:2})));
});

test('observed Autocom code remains a scoped reference without repair',()=>{
  const observed={...row,family:'bulletin:DAF_XF105_AUTOCOM_EBS',format:'observed_autocom_report_code',repair:null};
  const index=createMiniReferenceIndex(parseMiniReferenceSnapshot(encode([observed],{schema:2})));
  assert.deepEqual(index.lookup(observed.family,observed.format,observed.code),observed);
  assert.equal(index.lookup(observed.family,'literal',observed.code),undefined);
});


test('Mercedes six-digit manufacturer display codes retain exact ECU namespaces and leading zeros',()=>{
  const cpc={...row,family:'bulletin:MB_WIS_CPC_2012',format:'manufacturer_display_hex',code:'00AB12'};
  const tcm={...cpc,family:'bulletin:MB_WIS_TCM_2012'};
  const index=createMiniReferenceIndex(parseMiniReferenceSnapshot(encode([cpc,tcm])));
  assert.deepEqual(index.lookup(cpc.family,cpc.format,cpc.code),cpc);
  assert.deepEqual(index.lookup(tcm.family,tcm.format,tcm.code),tcm);
  assert.equal(index.lookup(tcm.family,tcm.format,'AB12'),undefined);
  assert.equal(index.lookup(tcm.family,'manufacturer_display_code',tcm.code),undefined);
  for(const code of ['AB12','000AB12','00ab12','00GB12','0xAB12']){
    assert.throws(()=>parseMiniReferenceSnapshot(encode([{...cpc,code}])),/manufacturer display hex code/);
  }
});


test('expanded local research export remains separate from signed package limit',()=>{
  const v2=encode([{...row,repair}],{schema:2});
  const padded=Buffer.alloc(MINI_REFERENCE_MAX_BYTES+1,0x20);
  v2.copy(padded);
  assert.throws(()=>parseMiniReferenceSnapshot(padded),/payload size/);
  assert.equal(parseMiniResearchExport(padded).rowCount,1);
  const v1=encode([row]);
  padded.fill(0x20);v1.copy(padded);
  assert.throws(()=>parseMiniResearchExport(padded),/schema 1 payload size/);
  assert.throws(()=>parseMiniResearchExport(Buffer.alloc(MINI_RESEARCH_EXPORT_MAX_BYTES+1)),/payload size/);
});

test('research partitions preserve every exact row and enforce runtime byte limit',()=>{
  const bytes=encode([{...row,repair},{...other,repair:null}],{schema:2});
  const limit=Math.max(encode([{...row,repair}],{schema:2}).length,encode([{...other,repair:null}],{schema:2}).length);
  const result=partitionMiniResearchExport(bytes,undefined,limit);
  assert.equal(result.chunks.length,2);
  assert.equal(result.rowCount,2);
  assert.equal(result.sourceSha256,createHash('sha256').update(bytes).digest('hex'));
  assert.ok(result.chunks.every(chunk=>chunk.length<=limit));
  assert.deepEqual(result.chunks.flatMap(chunk=>parseMiniReferenceSnapshot(chunk).rows),parseMiniResearchExport(bytes).rows);
  assert.throws(()=>partitionMiniResearchExport(bytes,undefined,10),/row exceeds/);
  assert.throws(()=>partitionMiniResearchExport(bytes,'0'.repeat(64)),/checksum/);
});

test('new manufacturer bulletin pairs retain exact namespace and reject generic substitution',()=>{
  const eec={...row,family:'bulletin:FUSO_FE_FG_EEC_C1006210',format:'manufacturer_display_pair',code:'SPN 3361 FMI 18'};
  const duonic={...eec,family:'bulletin:FUSO_FE_FG_DUONIC_C1005630',code:'SPN 520744 FMI 31'};
  const esc={...row,family:'bulletin:DTNA_MERITOR_WABCO_ESC_FL809',format:'manufacturer_sid_fmi',code:'SID 88 FMI 13'};
  for(const schema of [1,2]){
    const rows=[esc,duonic,eec].map(r=>schema===2?{...r,repair:null}:r);
    const bytes=encode(rows,{schema});
    const result=parseMiniResearchExport(bytes);
    const index=createMiniReferenceIndex(result);
    assert.deepEqual(result.rows,rows);
    assert.equal(index.lookup(eec.family,'spn_fmi',eec.code),undefined);
    assert.equal(index.lookup(esc.family,'sid_fmi',esc.code),undefined);
    assert.equal(index.lookup(duonic.family,eec.format,eec.code),undefined);
  }
  for(const bad of [
    {...eec,family:'bulletin:FUSO_OTHER'},
    {...eec,code:'SPN 524288 FMI 18'},
    {...eec,code:'SPN 3361 FMI 32'},
    {...eec,code:'SID 89 FMI 13'},
    {...esc,family:'bulletin:WABCO_OTHER'},
    {...esc,code:'SID 256 FMI 13'},
    {...esc,code:'SID 88 FMI 32'},
    {...esc,code:'SPN 88 FMI 13'},
  ])assert.throws(()=>parseMiniReferenceSnapshot(encode([bad])),/invalid manufacturer/);
});
