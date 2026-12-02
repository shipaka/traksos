import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectKnorrSourceFormat,inspectKnorrEdition } from '../scripts/inspectSitrakKnorrSourceFormat.mjs';
const row=(system='KNORREBS',dtc='P0E0400',spn='1038',fmi='0')=>({system,dtc,spn,fmi,description_ru:'Исходный текст'});
test('recognizes known source packing without asserting protocol',()=>{
 const r=inspectKnorrSourceFormat(row());
 assert.equal(r.sourcePackingMatch,true);assert.deepEqual(r.sourcePackingObservation,{sourcePairFirst:1038,sourcePairSecond:0});
 assert.equal(r.protocol,null);assert.equal(r.transport,null);assert.equal(r.oemMeaningVerified,false);
});
test('restores all four display categories',()=>{
 for(const [letter,offset] of [['P',0],['C',64],['B',128],['U',192]]){
   const r=inspectKnorrSourceFormat(row('KNORREBS',letter+'010203',String(513+offset),'3'));
   assert.equal(r.sourcePackingMatch,true);
 }
});
test('never applies EBS formula to ABS8 or ECAS, even for identical code',()=>{
 for(const family of ['KNORRABS8','ECAS_KNORR']){
   const r=inspectKnorrSourceFormat(row(family));
   assert.equal(r.packingStatus,'family_not_supported');assert.equal(r.sourcePackingObservation,null);assert.equal(r.sourcePackingMatch,null);
 }
});
test('preserves raw identifiers and refuses malformed display syntax',()=>{
 for(const code of ['PFF0400','P0E04','0E0400','P0E040Z']){
   const r=inspectKnorrSourceFormat(row('KNORREBS',code));assert.equal(r.rawDtc,code);assert.equal(r.packingStatus,'unsupported_syntax');
 }
});
test('distinguishes source mismatch from missing and out-of-range values',()=>{
 assert.equal(inspectKnorrSourceFormat(row('KNORREBS','P0E0400','1039','0')).packingStatus,'source_pair_differs');
 assert.equal(inspectKnorrSourceFormat(row('KNORREBS','P0E0400','',null)).packingStatus,'source_pair_unavailable');
 assert.equal(inspectKnorrSourceFormat(row('KNORREBS','P0E04FF','1038','255')).decimalPairInRange,false);
});
test('flags FMI prefix without treating it as verified fault meaning',()=>{
 const r=inspectKnorrSourceFormat({...row('KNORRABS8'),description_ru:'FMI 2: Данные нестабильны'});
 assert.equal(r.descriptionStartsWithFmi,true);assert.equal(r.oemMeaningVerified,false);
 assert.equal(inspectKnorrSourceFormat({...row(),description_ru:''}).missingRu,true);
});
test('rejects unknown family and incomplete edition',()=>{
 assert.throws(()=>inspectKnorrSourceFormat(row('OTHER')),/family/);
 assert.throws(()=>inspectKnorrEdition([],{}),/edition/);
});
