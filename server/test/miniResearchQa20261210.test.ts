import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchGroupKey,researchDecisionError,researchHttps,researchDate,researchTerm} from '../../web/src/screens/miniResearchQa20261210.ts';

test('QA24H-19-03/04/10 group identity is stable across object key ordering and keeps targets distinct',()=>{
  assert.equal(researchGroupKey({edition:'e',code:'001',target:null}),researchGroupKey({target:null,code:'001',edition:'e'}));
  assert.notEqual(researchGroupKey({edition:'e',code:'001',target:null}),researchGroupKey({edition:'e',code:'002',target:null}));
  assert.notEqual(researchGroupKey({edition:'e',code:'001',target:null}),researchGroupKey({edition:'e',code:'001',target:'t'}));
});
test('QA24H-19-05 decision fields follow server status-specific constraints',()=>{
  const sha='a'.repeat(40);
  assert.ok(researchDecisionError('VERIFIED','',sha,''));
  assert.ok(researchDecisionError('VERIFIED','source','',''));
  assert.ok(researchDecisionError('REJECTED','   ','',''));
  assert.ok(researchDecisionError('RELEASED','source',sha,''));
  for(const version of ['0','-1','1.5','2147483648','1e2'])assert.ok(researchDecisionError('RELEASED','source',sha,version));
  assert.ok(researchDecisionError('IN_REVIEW','source','ABC',''));
  assert.equal(researchDecisionError('VERIFIED','source',sha,''),'');
  assert.equal(researchDecisionError('RELEASED','source',sha,'2147483647'),'');
  assert.equal(researchDecisionError('IN_REVIEW','','',''),'');
});
test('QA24H-19-13 source must use HTTPS without embedded credentials',()=>{
  assert.equal(researchHttps('https://example.invalid/manual.pdf'),true);
  for(const url of ['http://example.invalid','javascript:alert(1)','https://user:secret@example.invalid','not-a-url',''])assert.equal(researchHttps(url),false,url);
});
test('QA24H-19-07/08/12 technical labels retain known terms and dates specify Moscow time',()=>{
  assert.equal(researchTerm('TRUCK'),'Тягач');
  assert.equal(researchTerm('TRUCK_PORT'),'Диагностический разъём тягача');
  assert.equal(researchTerm('UNKNOWN'),'Не определён');
  assert.equal(researchTerm('UDS'),'UDS');
  assert.match(researchDate('2026-12-10T05:08:59.248Z'),/08:08:59.*МСК/);
  assert.equal(researchDate('not-a-date'),'Дата неизвестна');
});
