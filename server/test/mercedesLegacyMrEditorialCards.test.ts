import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const packet=JSON.parse(readFileSync(new URL('../data/dtc-editorial/mercedes-legacy-mr-cards.json',import.meta.url),'utf8'));
const pack=inspectIntake(readFileSync(new URL('../data/dtc-candidates/mercedes-wave27-legacy.json',import.meta.url),'utf8'));
const reviewedDiagrams: Record<string, readonly string[]> = {
  'can': ['0101','0102','0104','0149','0204'],
  'sync': ['0308','0309','0310','0311','0312','0313','0408','0409','0412','0413'],
  'speed-fan': ['0530','0612','0631'],
  'thermal': ['1015','1016','1115','1116','1515','1516'],
  'boost': ['1215','1216','1315','1316','1415','1416','1417','1820','1822'],
  'oil': ['1615','1616','1617','2017','2020','2021','2026'],
  'fuel-pressure': ['1917'],
  'pld': ['5026','5027','5028','5126','5127','5128','5226','5227','5228','5326','5327','5328'],
  'correction': ['9044','9045','9144','9145','9244','9245','9344','9345'],
};
const diagramByCode=new Map(Object.entries(reviewedDiagrams).flatMap(([group,codes])=>codes.map(code=>[code,'illustrations/mercedes-legacy-mr-'+group+'-diagnostic.svg'] as const)));
test('85 Mercedes MR editorial cards match exact pre-existing candidate identities',()=>{
  assert.equal(packet.schema,1);assert.equal(packet.cards.length,85);
  const ids=new Set<string>(), usedDiagrams=new Set<string>();
  assert.equal(diagramByCode.size,61);
  for(const card of packet.cards){
    const identity=JSON.stringify([card.protocol,card.make,card.ecu,card.variant,card.code]);
    assert.ok(!pack.conflictingIdentities.includes(identity));
    const matches=pack.unique.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===identity);
    assert.equal(matches.length,1,identity);
    const [id,r]=matches[0];assert.ok(!ids.has(id));ids.add(id);
    assert.equal(card.package,'mercedes-wave27-legacy.json');
    assert.equal(card.protocol,'OEM');assert.equal(card.ecu,'MR');assert.equal(card.variant,'MB_LEGACY_MR');
    assert.match(card.code,/^\d{4}$/);
    assert.equal(card.expectedDescription,r.description);assert.equal(card.sourceUrl,r.source);
    assert.equal(card.editorial.sourceLocator,r.locator);
    for(const l of [card.editorial.ru,card.editorial.en]){
      assert.ok(l.scope.includes('MB_LEGACY_MR'));assert.ok(l.meaning);assert.ok(l.checks);
      for(const field of ['measurements','wiring','location'])assert.equal(l[field],null);
      const diagram=diagramByCode.get(card.code);
      if(!diagram){assert.equal(l.illustrations,null);continue;}
      assert.equal(l.illustrations?.split(' — ')[0],diagram);
      assert.match(l.illustrations,/не монтажная|not installation/i);
      const svg=readFileSync(new URL('../data/dtc-editorial/'+diagram,import.meta.url),'utf8');
      assert.match(svg,/^<svg [^>]+viewBox=/);
      assert.doesNotMatch(svg,/<(?:script|image|foreignObject)\b|\bhref=|\bon[a-z]+=/i);
      usedDiagrams.add(diagram);
    }
  }
  assert.equal(ids.size,85);
  assert.equal(usedDiagrams.size,9);
  const lookup=(code:string)=>packet.cards.find((r:any)=>r.code===code);
  assert.ok(lookup('0101'));assert.equal(lookup('101'),undefined);
  assert.ok(lookup('0311').editorial.ru.checks.includes('синхронизации'));
  assert.ok(lookup('2020').editorial.ru.checks.includes('остановить двигатель'));
  assert.ok(lookup('5026').editorial.ru.checks.includes('Не подавать внешнее напряжение'));
  assert.equal(packet.cards.filter((r:any)=>r.titleRu.startsWith('Насосный элемент PLD')).length,24);
  assert.equal(packet.cards.filter((r:any)=>/^Цилиндр \d+:/.test(r.titleRu)).length,15);
});
