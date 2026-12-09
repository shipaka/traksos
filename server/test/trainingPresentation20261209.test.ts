import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveLearningRole,normalizeLearningQuery,learningTopicMatches,canFinishOverview,towingPracticeStage} from '../../web/src/screens/trainingPresentation20261209.ts';
import {scenariosForRole} from '../../web/src/screens/scenarioLibrary.ts';
test('all learning surfaces share deterministic hybrid and owner-linked role presentation',()=>{
  assert.equal(resolveLearningRole('performer',['master','tow']),'master');
  assert.equal(resolveLearningRole('performer',['tow']),'tow');
  assert.equal(resolveLearningRole('client',['client'],'fleet-owner'),'driver');
  assert.equal(resolveLearningRole('client',['driver']),'driver');
  assert.equal(resolveLearningRole('service',['master','service']),'service');
});
test('scenario search normalizes internal spaces and topics stay scoped',()=>{
  assert.equal(normalizeLearningQuery('  НЕ   ОТКРЫВАЕТСЯ '),'не открывается');
  assert.deepEqual(scenariosForRole('owner','не   открывается'),scenariosForRole('owner','не открывается'));
  const items=[{category:'A',id:'1'},{category:'B',id:'2'}];
  assert.deepEqual(learningTopicMatches(items,'A'),[items[0]]);
  assert.deepEqual(learningTopicMatches(items,''),items);
});
test('completed overview cannot be marked repeatedly and towing first step is role specific',()=>{
  assert.equal(canFinishOverview(2,3,false),true);
  assert.equal(canFinishOverview(2,3,true),false);
  assert.equal(canFinishOverview(1,3,false),false);
  const stage={explanation:'Гидравлика',why:'Мастер',title:'Демо'};
  assert.equal(towingPracticeStage(stage,'master',0),stage);
  assert.equal(towingPracticeStage(stage,'tow',1),stage);
  assert.match(towingPracticeStage(stage,'tow',0).explanation,/массу.*погрузки.*подачи и назначения/);
  assert.doesNotMatch(towingPracticeStage(stage,'tow',0).explanation,/Гидравлика/);
});
