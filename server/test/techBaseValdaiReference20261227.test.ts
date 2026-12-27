import test from 'node:test';
import assert from 'node:assert/strict';
import {VALDAI_REFERENCE_VARIANTS as variants,VALDAI_FAMILY_REFERENCES as cards} from '../src/domain/techbaseValdaiReference.ts';
import {placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';

test('Valdai identity references use five distinct truck series and no inferred fit or diagnostics',()=>{
 assert.equal(cards.length,5);assert.equal(new Set(cards.map(d=>d.id)).size,5);
 for(const d of cards){
  assert.equal(d.kind,'truck');assert.equal(d.vehicleMake,'ГАЗ');assert.equal(d.applicability,'model');assert.equal(d.models.length,1);
  assert.equal(d.modelYearFrom,undefined);assert.equal(d.modelYearTo,undefined);assert.equal(d.materialDiagnosticKey,undefined);assert.equal(d.materialParameters,undefined);assert.equal(d.illustratedMaterial?.part,undefined);assert.equal(d.illustratedMaterial?.relatedDtc,undefined);assert.equal(d.illustratedMaterial?.placementSketch,undefined);
  assert.match(d.url!,/^https:\/\/stt\.ru\//);assert.match(d.illustratedMaterial!.notes!.checks,/https:\/\/www\.avtogaz\.ru\//);
  const v=variants.find(v=>v.label===d.models[0])!;assert.equal(d.catalogFolder?.series,v.key);
  assert.ok(d.illustratedMaterial!.path.every(s=>s.length<=38));assert.ok(Object.values(d.illustratedMaterial!.notes!).every(s=>s.length<=350));
  const placements=placeTechFolderEntry({...d,illustratedRef:{id:d.id,version:'r1'}});assert.equal(placements.length,1);assert.equal(placements[0].series,v.key);
 }
 assert.doesNotMatch(cards.find(d=>d.models[0]==='Валдай 45')!.illustratedMaterial!.notes!.purpose,/490|1040/);
 assert.match(cards.find(d=>d.models[0]==='Валдай 45 PRO')!.illustratedMaterial!.notes!.purpose,/490.*1040/);
});
