import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';

const packet=JSON.parse(readFileSync(new URL('../data/dtc-editorial/kamaz-m240-cards.json',import.meta.url),'utf8'));
const names=['kamaz-m240-blink-aec0705119.json','kamaz-m240-aec0705119-r1.json'];
const packages=new Map(names.map(name=>[name,inspectIntake(readFileSync(new URL('../data/dtc-candidates/'+name,import.meta.url),'utf8'))]));
test('306 Kamaz M240 cards are mapped to exact existing intake candidates',()=>{
  assert.equal(packet.schema,1);
  assert.equal(packet.cards.length,306);
  const ids=new Set<string>();
  const byPackage:Record<string,number>={};
  for(const card of packet.cards){
    const pack=packages.get(card.package)!;
    assert.ok(pack);
    const identity=JSON.stringify([card.protocol,card.make,card.ecu,card.variant,card.code]);
    assert.ok(!pack.conflictingIdentities.includes(identity));
    const matches=pack.unique.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===identity);
    assert.equal(matches.length,1,identity);
    const [id,r]=matches[0];
    assert.ok(!ids.has(id));ids.add(id);
    assert.equal(card.expectedDescription,r.description);
    assert.equal(card.sourceUrl,r.source);
    assert.equal(card.editorial.sourceLocator,r.locator);
    assert.ok(card.titleRu&&card.titleEn);
    assert.ok(card.editorial.ru.scope.includes('07.05.119'));
    assert.ok(card.editorial.en.scope.includes('07.05.119'));
    for(const l of [card.editorial.ru,card.editorial.en]){
      assert.ok(l.meaning&&l.checks);
      for(const field of ['measurements','wiring','location','illustrations'])assert.equal(l[field],null);
    }
    byPackage[card.package]=(byPackage[card.package]??0)+1;
  }
  assert.equal(ids.size,306);
  assert.deepEqual(byPackage,{[names[0]]:32,[names[1]]:274});
  assert.equal(packages.get(names[0])!.unique.length,32);
  assert.equal(packages.get(names[1])!.unique.length,274);
});
test('lamp codes, SPN/FMI and ambiguous source mappings stay separate',()=>{
  const lamp=packet.cards.filter((r:any)=>r.package===names[0]);
  assert.ok(lamp.every((r:any)=>r.protocol==='OEM'&&r.ecu==='ABIT M240 BLINK REFERENCE'&&r.editorial.ru.scope.includes('Ламповый код')));
  const spn=packet.cards.filter((r:any)=>r.package===names[1]);
  assert.ok(spn.every((r:any)=>r.protocol==='J1939'&&/^\d+:\d+$/.test(r.code)));
  const ambiguous=spn.find((r:any)=>r.code==='639:19');
  assert.ok(ambiguous.editorial.ru.meaning.includes('U0113 / P0863'));
  assert.ok(ambiguous.editorial.ru.meaning.includes('Однозначное соответствие не установлено'));
  assert.ok(ambiguous.editorial.ru.checks.includes('Не выбирать причину только по паре'));
  const injectors=lamp.filter((r:any)=>r.titleRu.startsWith('Цепь форсунки'));
  assert.equal(injectors.length,12);
  assert.ok(injectors.every((r:any)=>r.editorial.ru.checks.includes('фактической комплектации')));
});

test('all remaining source rows preserve alternate meanings, missing labels and configured list references',()=>{
  const spn=packet.cards.filter((r:any)=>r.package===names[1]);
  for(const code of ['1188:5','1188:4','1188:3']){
    const r=spn.find((x:any)=>x.code===code);
    assert.ok(r.editorial.ru.meaning.includes('альтернативная строка'));
    assert.ok(r.editorial.ru.meaning.includes('Однозначное соответствие не установлено'));
    assert.ok(r.editorial.en.meaning.includes('No unique mapping'));
  }
  for(const code of ['173:0','175:0','174:0'])assert.ok(spn.find((r:any)=>r.code===code).editorial.ru.meaning.includes('обозначение в исходной таблице отсутствует'));
  assert.equal(spn.filter((r:any)=>r.editorial.ru.meaning.includes('указатель на настроенный список')).length,5);
  assert.ok(spn.find((r:any)=>r.code==='641:9').editorial.ru.meaning.includes('P01240'));
});
