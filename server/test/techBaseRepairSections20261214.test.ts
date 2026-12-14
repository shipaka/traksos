import test from 'node:test';
import assert from 'node:assert/strict';
import {editorialDetails} from '../src/domain/sharedDtcEditorial.ts';
import {techBaseRepairSections} from '../../web/src/screens/techBaseRepairSections.ts';
test('canonical editorial details retain every value and clearly show missing evidence',()=>{
 const l={scope:'BM930, exact ECU unconfirmed',meaning:'Open circuit',location:'Left rear',checks:'Isolate and inspect harness',measurements:null,wiring:null,illustrations:null};
 const details=editorialDetails({sourceLocator:'source row 4340',ru:l,en:l});
 const ru=techBaseRepairSections(details.detailRu)!;
 assert.equal(ru.length,8);
 assert.deepEqual(ru.map(s=>s.value),[l.scope,l.meaning,l.location,l.checks,'Нет подтверждённых данных','Нет подтверждённых данных','Нет подтверждённых данных','source row 4340']);
 assert.equal(techBaseRepairSections(details.detailEn)?.[4].value,'No confirmed data');
});
test('legacy free text and partial, reordered or malformed details remain unchanged by caller',()=>{
 assert.equal(techBaseRepairSections('Legacy DTC text'),null);
 assert.equal(techBaseRepairSections('Применимость: X\nРасшифровка: Y'),null);
 const l={scope:'X',meaning:'Y',location:null,checks:'Z',measurements:null,wiring:null,illustrations:null};
 const lines=editorialDetails({sourceLocator:'row',ru:l,en:l}).detailRu.split('\n');
 [lines[0],lines[1]]=[lines[1],lines[0]];
 assert.equal(techBaseRepairSections(lines.join('\n')),null);
});
