import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseMiniReferenceSnapshot, createMiniReferenceIndex } from '../src/domain/miniReferenceSnapshot.ts';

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
