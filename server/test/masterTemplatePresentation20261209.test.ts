import test from 'node:test';
import assert from 'node:assert/strict';
import {sameTemplateDraft,templateMatches,templateQuantityValid,templateTime} from '../../web/src/screens/masterTemplatePresentation20261209.ts';
test('template no-op comparison preserves exact milli and kopeck values',()=>{
  const a={title:'Диагностика',unit:'работа',quantityMilli:1001,referenceUnitPriceKopecks:null};
  assert.ok(sameTemplateDraft(a,{...a}));
  assert.equal(sameTemplateDraft(a,{...a,referenceUnitPriceKopecks:0}),false);
  assert.equal(sameTemplateDraft(a,{...a,quantityMilli:1000}),false);
});
test('quantity exact bounds and decimal syntax',()=>{
  for(const s of ['0','0,000','1000,001','1.0001','1e2','-1'])assert.equal(templateQuantityValid(s),false,s);
  for(const s of ['0,001','1.001','1000','1000,000'])assert.ok(templateQuantityValid(s),s);
});
test('case-insensitive local template search and explicit Moscow date',()=>{
  assert.ok(templateMatches({title:'Диагностика',unit:'час'},' ДИАГНОСТИКА '));
  assert.ok(templateMatches({title:'Диагностика',unit:'час'},'час'));
  assert.equal(templateMatches({title:'Диагностика',unit:'час'},'ремонт'),false);
  assert.match(templateTime('2026-12-09T05:00:00Z'),/08:00:00 МСК/);
});
