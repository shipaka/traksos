import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTrakBotPartIntent as parse} from '../src/domain/trakbotPartIntent.ts';
test('exact canonical and common noisy spelling describe the same search',()=>{
  const expected={kind:'part-name',category:'speed-sensor',label:'Датчик скорости',make:'Scania'};
  assert.deepEqual(parse('Мне нужен датчик скорости на Scania'),expected);
  assert.deepEqual(parse('датчик скорсти на сканию'),expected);
  assert.deepEqual(parse('ДАТЧИК СКОРСОТИ на Скании!'),expected);
});
test('two makes or two distinct parts do not select a guess',()=>{
  assert.equal(parse('датчик скорости на Scania, MAN').field,'vehicle');
  assert.equal(parse('датчик скорости и масляный фильтр').field,'part');
  assert.equal(parse('не датчик скорости, нужен фильтр').field,'part');
});
test('near names with distinct qualifiers remain distinct',()=>{
  assert.equal(parse('датчик давления масла Volvo').category,'oil-pressure-sensor');
  assert.equal(parse('датчик давления воздуха на МАЗ').category,'air-pressure-sensor');
  assert.equal(parse('датчик давления').field,'part');
});
test('articles remain exact and VIN or multiple articles do not produce a search',()=>{
  assert.deepEqual(parse('OEM: A-001/23 на Mercedes'),{kind:'article',article:'A-001/23',make:'Mercedes'});
  assert.equal(parse('артикул WDB9634031L123456').field,'article');
  assert.equal(parse('артикул A123 и артикул B456').field,'article');
});
test('jokes, URLs, and unrelated text do not start a search',()=>{
  for(const a of ['привет','штука возле коробки','ха ха','найди https://example.test датчик скорости','a'.repeat(241)])
    assert.equal(parse(a).kind,'unrecognized');
});
