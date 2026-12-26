import test from 'node:test';
import assert from 'node:assert/strict';
import {THERMOKING_ADVANCER_EMEA_REFERENCES as cards,ADVANCER_EMEA_MODELS as models} from '../src/domain/techbaseThermoKingAdvancer.ts';

test('22 unique component-only EMEA references with exact edition and source pages',()=>{
 assert.equal(cards.length,22);assert.equal(new Set(cards.map(d=>d.id)).size,22);
 assert.deepEqual(cards.map(d=>Number(d.url?.split('#page=')[1])),[22,24,24,25,25,27,27,27,27,30,30,30,30,30,30,44,47,52,57,60,64,65]);
 for(const c of cards){
  assert.equal(c.kind,'component');assert.equal(c.vehicleMake,null);assert.equal(c.componentMake,'Thermo King');assert.equal(c.audience,'master');assert.equal(c.applicability,'component');
  assert.match(c.source,/TK 61738-2-OP-EN, Rev\. E \(12\/2023\)/);assert.match(c.url!,/^https:\/\/www\.emea-user-manuals\.thermoking\.com\//);
  assert.deepEqual(c.models,c.id.endsWith('spectrum-zones')?['A-500 Spectrum']:[...models]);
  assert.equal(c.modelYearFrom,undefined);assert.equal(c.modelYearTo,undefined);assert.equal(c.catalogFolder,undefined);
  assert.equal(c.materialDiagnosticKey,undefined);assert.equal(c.catalogLiteralCode,undefined);assert.equal(c.materialPneumaticPorts,undefined);assert.equal(c.materialParameters,undefined);
  assert.equal(c.illustratedMaterial?.relatedDtc,undefined);assert.equal(c.illustratedMaterial?.part,undefined);assert.equal(c.illustratedMaterial?.placementSketch,undefined);assert.equal(c.illustratedMaterial?.orderReferenceServices,undefined);
  assert.match(c.warning,/применимость РФ, DTC, запчасти, пины и доступ Mini не подтверждены/);
 }
});
test('functional diagrams are original conceptual maps, with bounded labels and no operation steps',()=>{
 for(const c of cards){const m=c.illustratedMaterial!;
  assert.equal(m.status,'approved');assert.equal(m.version,'r1');assert.equal(c.materialStructure?.version,m.version);
  assert.deepEqual(c.materialStructure?.coverage,{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'});
  assert.equal(c.materialStructure?.component.id,c.id);assert.equal(m.path.length,3);assert.ok(m.path.every(s=>s.trim()&&s.length<=38),c.id);
  assert.match(m.caption,/Не схема соединений/);assert.ok(m.notes);assert.ok(Object.values(m.notes).every(s=>s.trim()),c.id);
 }
 assert.match(cards.find(c=>c.id.endsWith('pressure-protection'))!.illustratedMaterial!.notes!.checks,/Не вскрывать/);
 assert.match(cards.find(c=>c.id.endsWith('shutdown-categories'))!.illustratedMaterial!.notes!.checks,/не перезапускать/);
 assert.match(cards.find(c=>c.id.endsWith('automatic-start'))!.illustratedMaterial!.notes!.checks,/Не приближаться/);
});
