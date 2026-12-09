import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveLearningRole,normalizeLearningSearch,learningDescriptionValid} from '../../web/src/screens/learningRolePresentation20261209.ts';
import {scenariosForRole} from '../../web/src/screens/scenarioLibrary.ts';
test('one learning role for dual performer and fleet-linked customer',()=>{
  assert.equal(resolveLearningRole('performer',['master','tow']),'master');
  assert.equal(resolveLearningRole('performer',['tow']),'tow');
  assert.equal(resolveLearningRole('client',['client'],'owner-id'),'driver');
  assert.equal(resolveLearningRole('service',['client'],'owner-id'),'service');
});
test('scenario search collapses internal whitespace',()=>{
  assert.equal(normalizeLearningSearch('  НЕ\u00a0  открывается  '),'не открывается');
  assert.deepEqual(scenariosForRole('owner','не   открывается'),scenariosForRole('owner','не открывается'));
});
test('training text validation counts trimmed characters',()=>{
  assert.equal(learningDescriptionValid('  1234  '),false);
  assert.equal(learningDescriptionValid('  12345  '),true);
});
