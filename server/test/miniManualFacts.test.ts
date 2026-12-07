import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseMiniManualFacts,createMiniManualFactsIndex } from '../src/domain/miniManualFacts.ts';
import { parseMiniReferenceSnapshot } from '../src/domain/miniReferenceSnapshot.ts';

const row={group:'x6000-wp13',title:'WP13',maker:'Shacman',model:'X6000',system:'ENGINE',
  kind:'conflict',label:'Масло',value:'23 л / 35–41 л: не использовать как универсальный объём',
  scope:'Сверить исполнение',source:'https://example.com/manual.pdf#page=526'};
function encode(rows:unknown[],patch:Record<string,unknown>={}){
  return Buffer.from(JSON.stringify({schema:1,publication:'research_only',recordType:'manual_facts',rowCount:rows.length,rows,...patch}));
}
test('manual facts preserve conflict, scope and exact selection',()=>{
  const raw=encode([row]);
  const s=parseMiniManualFacts(raw,createHash('sha256').update(raw).digest('hex'));
  assert.equal(s.rowCount,1);
  assert.deepEqual(s.rows[0],row);
  assert.equal(createMiniManualFactsIndex(s).group('x6000-wp13')[0].kind,'conflict');
  assert.deepEqual(createMiniManualFactsIndex(s).group('wp13'),[]);
  assert.throws(()=>parseMiniReferenceSnapshot(raw));
});
test('rejects altered hash, publication, malformed or mixed scope and duplicate rows',()=>{
  assert.throws(()=>parseMiniManualFacts(encode([row]),'0'.repeat(64)),/checksum/);
  assert.throws(()=>parseMiniManualFacts(encode([row],{publication:'published'})));
  assert.throws(()=>parseMiniManualFacts(encode([{...row,source:'http://example.com'}])));
  assert.throws(()=>parseMiniManualFacts(encode([{...row,source:'https://a:b@example.com'}])));
  assert.throws(()=>parseMiniManualFacts(encode([{...row,code:'P001'}])));
  assert.throws(()=>parseMiniManualFacts(encode([{...row,kind:'dtc'}])));
  assert.throws(()=>parseMiniManualFacts(encode([row,row])),/duplicate/);
  assert.throws(()=>parseMiniManualFacts(encode([row,{...row,label:'Я',model:'F3000'}])),/scope/);
  assert.throws(()=>parseMiniManualFacts(encode([{...row,label:'Я'},row])),/unsorted/);
});
