import test from 'node:test';
import assert from 'node:assert/strict';
import { convertSitrak,SITRAK_CREDIT } from '../src/domain/sitrakDtcAdapter.ts';
import { parseIntake } from '../src/domain/sharedDtcIntake.ts';
const r={system:'TEST ECU',spn:'00110',fmi:'03',dtc:'P0001',description_ru:'Тест',description_en:'Synthetic'};
const convert=(rows:unknown[])=>convertSitrak(JSON.stringify(rows));
test('one source row may have two identifiers, not two source faults',()=>{
  const result=convert([r]);const rows=parseIntake(result.json).records;
  assert.equal(result.report.convertedRows,1);assert.equal(result.report.candidateRows,2);
  assert.deepEqual(rows.map(x=>[x.protocol,x.code]),[['J1939','110:3'],['OEM','P0001']]);
  assert.ok(rows.every(x=>x.evidence==='candidate'&&x.variant==='UNSPECIFIED'&&x.locator.includes(SITRAK_CREDIT)));
});
test('same code in different systems is kept separate',()=>{
  const result=convert([r,{...r,system:'OTHER'}]);assert.equal(result.report.uniqueIdentities,4);
});
test('missing FMI never creates a J1939 pair; missing text is skipped',()=>{
  const result=convert([{...r,fmi:''},{...r,description_en:'',description_ru:''},{...r,fmi:'32',dtc:''}]);
  assert.equal(result.report.skippedRows,2);assert.equal(result.report.spnPairs,0);assert.equal(result.report.oemAliases,1);
});
test('duplicate and conflicting descriptions are reported without replacement',()=>{
  const result=convert([r,r,{...r,description_ru:'Другой тест'}]);
  assert.equal(result.report.duplicateRows,2);assert.equal(result.report.conflictingIdentities.length,2);
});
test('source and package fingerprints are deterministic; source text is not invented',()=>{
  const a=convert([{...r,description_en:undefined}]),b=convert([{...r,description_en:undefined}]);
  assert.equal(a.report.packageSha256,b.report.packageSha256);
  assert.equal(parseIntake(a.json).records[0].description,'RU: Тест');
});
