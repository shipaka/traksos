import test from 'node:test';
import assert from 'node:assert/strict';
import {CARRIER_SUPRA_HE_ST_REFERENCES as cards,CARRIER_SUPRA_HE_ST_MODELS as models} from '../src/domain/techbaseCarrierSupraHe.ts';

test('23 distinct selected facts, ten exact single-temperature variants, no attachment to truck model or diagnostic path',()=>{
 assert.equal(cards.length,23);assert.equal(new Set(cards.map(d=>d.id)).size,23);assert.equal(models.length,10);
 assert.deepEqual(cards.map(d=>Number(d.url?.split('#page=')[1])),[4,5,5,5,6,6,6,6,7,7,7,7,8,8,8,8,9,9,9,10,11,13,13]);
 for(const c of cards){assert.equal(c.kind,'component');assert.equal(c.vehicleMake,null);assert.equal(c.componentMake,'Carrier Transicold');assert.equal(c.applicability,'component');assert.equal(c.audience,'master');assert.deepEqual(c.models,[...models]);assert.ok(c.models.every(m=>!m.includes('MT')));
  assert.match(c.source,/62-61932-04 Rev\.04 \(06\/2023\), Single Temperature/);assert.match(c.url!,/^https:\/\/www\.shareddocs\.com\/hvac\/docs\/2000\/Public\/03\/supra-he-st-operator-english\.pdf#page=/);
  assert.match(c.warning,/MT, legacy Supra и Vector исключены/);assert.match(c.warning,/не подтверждает применимость РФ, VIN, годы, DTC, запчасти, пины или доступ Mini/);
  assert.equal(c.modelYearFrom,undefined);assert.equal(c.modelYearTo,undefined);assert.equal(c.catalogFolder,undefined);assert.equal(c.materialDiagnosticKey,undefined);assert.equal(c.catalogLiteralCode,undefined);assert.equal(c.materialPneumaticPorts,undefined);assert.equal(c.materialParameters,undefined);assert.equal(c.illustratedMaterial?.relatedDtc,undefined);assert.equal(c.illustratedMaterial?.part,undefined);assert.equal(c.illustratedMaterial?.placementSketch,undefined);assert.equal(c.illustratedMaterial?.orderReferenceServices,undefined);
 }
});
test('conceptual maps use bounded labels and no test/restart/connection methods',()=>{
 for(const c of cards){const m=c.illustratedMaterial!;assert.equal(m.status,'approved');assert.equal(m.version,'r1');assert.equal(c.materialStructure?.version,m.version);assert.deepEqual(c.materialStructure?.coverage,{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'});assert.equal(c.materialStructure?.component.id,c.id);assert.equal(m.path.length,3);assert.ok(m.path.every(s=>s.trim()&&s.length<=38),c.id);assert.match(m.caption,/Не схема соединений/);assert.ok(m.notes);assert.ok(Object.values(m.notes).every(s=>s.trim()),c.id);}
 assert.match(cards.find(c=>c.id.endsWith('standby-voltage-variant'))!.illustratedMaterial!.notes!.checks,/не выполнять соединение/);
 assert.match(cards.find(c=>c.id.endsWith('alarm-context'))!.illustratedMaterial!.notes!.checks,/не сбрасывать или перезапускать/);
 assert.match(cards.find(c=>c.id.endsWith('pretrip'))!.illustratedMaterial!.notes!.checks,/не запускать испытание/);
});
