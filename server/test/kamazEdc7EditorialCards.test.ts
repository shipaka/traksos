import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const name='kamaz-edc7-p702v141-r1.json';
const pack=inspectIntake(readFileSync(new URL('../data/dtc-candidates/'+name,import.meta.url),'utf8'));
const packet=JSON.parse(readFileSync(new URL('../data/dtc-editorial/kamaz-edc7-p702v141-cards.json',import.meta.url),'utf8'));
test('all 235 EDC7 candidate identities become exact bilingual editorial inputs',()=>{
  assert.equal(packet.schema,1);
  assert.equal(packet.cards.length,235);
  assert.equal(pack.unique.length,235);
  const ids=new Set<string>();
  for(const card of packet.cards){
    assert.equal(card.package,name);
    const key=JSON.stringify([card.protocol,card.make,card.ecu,card.variant,card.code]);
    assert.ok(!pack.conflictingIdentities.includes(key));
    const matches=pack.unique.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===key);
    assert.equal(matches.length,1,key);
    const [id,r]=matches[0];
    assert.ok(!ids.has(id));ids.add(id);
    assert.equal(card.expectedDescription,r.description);
    assert.equal(card.sourceUrl,r.source);
    assert.equal(card.editorial.sourceLocator,r.locator);
    assert.ok(card.titleRu&&card.titleEn);
    assert.equal(card.protocol,'J1939');
    for(const l of [card.editorial.ru,card.editorial.en]){
      assert.ok(l.scope.includes('P702V141'));
      assert.ok(l.meaning&&l.checks);
      for(const field of ['measurements','wiring','location','illustrations'])assert.equal(l[field],null);
    }
    const sourceLabels=[...r.description.matchAll(/([PU][0-9A-F]{4}) \/ (\d-\d-\d) \//g)];
    for(const [,p,b] of sourceLabels){
      assert.ok(card.editorial.ru.meaning.includes(p+' / '+b));
      assert.ok(card.editorial.en.meaning.includes(p+' / '+b));
    }
  }
  assert.equal(ids.size,235);
});
test('all multiple mappings remain explicitly unresolved',()=>{
  const multi=packet.cards.filter((r:any)=>r.editorial.ru.meaning.includes('Однозначное соответствие не установлено'));
  assert.equal(multi.length,21);
  assert.equal(multi.filter((r:any)=>r.editorial.en.meaning.includes('No unique mapping')).length,21);
  const r=multi.find((r:any)=>r.code==='651:11');
  assert.ok(r.editorial.ru.meaning.includes('P0263'));
  assert.ok(r.editorial.ru.meaning.includes('P1213'));
  assert.ok(r.editorial.ru.meaning.includes('P1214'));
  assert.ok(r.editorial.ru.meaning.includes('P1215'));
  assert.ok(multi.every((r:any)=>r.editorial.ru.checks.includes('Не выбирать единственную причину')));
  assert.ok(packet.cards.find((r:any)=>r.code==='108:12').editorial.ru.meaning.includes('не самостоятельный подтверждённый код'));
});
