import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTrakBotPartIntent as parse,type TrakBotPartIntent} from '../src/domain/trakbotPartIntent.ts';
const field=(r:TrakBotPartIntent)=>r.kind==='clarify'?r.field:null;
const category=(r:TrakBotPartIntent)=>r.kind==='part-name'?r.category:null;
test('exact canonical and common noisy spelling describe the same search',()=>{
  const expected={kind:'part-name',category:'speed-sensor',label:'Датчик скорости',make:'Scania'};
  assert.deepEqual(parse('Мне нужен датчик скорости на Scania'),expected);
  assert.deepEqual(parse('датчик скорсти на сканию'),expected);
  assert.deepEqual(parse('ДАТЧИК СКОРСОТИ на Скании!'),expected);
});
test('two makes or two distinct parts do not select a guess',()=>{
  assert.equal(field(parse('датчик скорости на Scania, MAN')),'vehicle');
  assert.equal(field(parse('датчик скорости и масляный фильтр')),'part');
  assert.equal(field(parse('не датчик скорости, нужен фильтр')),'part');
});
test('near names with distinct qualifiers remain distinct',()=>{
  assert.equal(category(parse('датчик давления масла Volvo')),'oil-pressure-sensor');
  assert.equal(category(parse('датчик давления воздуха на МАЗ')),'air-pressure-sensor');
  assert.equal(field(parse('датчик давления')),'part');
});
test('articles remain exact and VIN or multiple articles do not produce a search',()=>{
  assert.deepEqual(parse('OEM: A-001/23 на Mercedes'),{kind:'article',article:'A-001/23',make:'Mercedes'});
  assert.equal(field(parse('артикул WDB9634031L123456')),'article');
  assert.equal(field(parse('артикул A123 и артикул B456')),'article');
});
test('jokes, URLs, and unrelated text do not start a search',()=>{
  for(const a of ['привет','штука возле коробки','ха ха','найди https://example.test датчик скорости','a'.repeat(241)])
    assert.equal(parse(a).kind,'unrecognized');
});
