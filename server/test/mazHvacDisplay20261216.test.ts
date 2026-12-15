import test from 'node:test';
import assert from 'node:assert/strict';
import {MAZ_5440_S_HVAC_DISPLAY} from '../src/domain/techbaseMaz5440SHvacDisplay.ts';
import {techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {materialSearchMatches} from '../../web/src/screens/techBaseSearchPresentation20261209.ts';

test('MAZ СУМ display strings stay literal and do not become diagnostic ECU codes',()=>{
 const rows=MAZ_5440_S_HVAC_DISPLAY;
 assert.equal(new Set(rows.map(d=>d.id)).size,10);
 for(const [code,slug] of [
  ['Er01','er01'],['er02','er02'],['ER03','er03'],['СУМ Er04','er04'],['Er05','er05'],
  ['Er06','er06'],['Er07','er07'],['====','offline'],['таймер НЖП','timer-a'],['регулятор НЖП','regulator-b'],
 ]){
  assert.deepEqual(rows.filter(d=>materialSearchMatches(code,d)).map(d=>d.id),['maz-5440-s-panel-'+slug],code);
 }
 for(const unsupported of ['Er00','Er08','SPN 1 FMI 0','J1939 Er01','A12b Er01']){
  assert.ok(rows.every(d=>!materialSearchMatches(unsupported,d)),unsupported);
 }
 for(const d of rows){
  assert.equal(d.materialDiagnosticKey,undefined,d.id);
  assert.equal(d.materialParameters,undefined,d.id);
 }
});

test('MAZ display sheets remain exact master r1 resources, without role or source leakage',()=>{
 const master=techBaseDirectoryForRoles(['master'],'master');
 for(const d of MAZ_5440_S_HVAC_DISPLAY){
  const summary=master.find(x=>x.id===d.id);
  assert.equal(summary?.url,undefined);
  assert.ok(summary&&!('illustratedMaterial' in summary),'directory must not inline the full illustration');
  assert.ok(summary&&'illustratedRef' in summary);
  const card=techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1');
  assert.equal(card?.illustratedMaterial.placementSketch,d.id);
  assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r2'),null);
  assert.equal(techBaseIllustratedVersionForRoles(['client'],'master',d.id,'r1'),null);
  assert.equal(techBaseIllustratedVersionForRoles([],'master',d.id,'r1'),null);
 }
});
