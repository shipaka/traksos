import test from 'node:test';
import assert from 'node:assert/strict';
import {editorialDetails} from '../src/domain/sharedDtcEditorial.ts';
import {techBaseRepairSections} from '../../web/src/screens/techBaseRepairSections.ts';
const sample={scope:'BM930, exact ECU unconfirmed',meaning:'Open circuit',location:'Left rear',checks:'Isolate and inspect harness',measurements:null,wiring:null,illustrations:null};
const details=editorialDetails({sourceLocator:'Internal row 4340',ru:sample,en:sample});
const reader=(src:string)=>src.split('\n').slice(0,7).join('\n');
test('canonical RU and EN reader fields display every confirmed fact, with honest unknowns',()=>{
 assert.deepEqual(techBaseRepairSections(reader(details.detailRu))?.map(s=>s.value),[sample.scope,sample.meaning,sample.location,sample.checks,'Нет подтверждённых данных','Нет подтверждённых данных','Нет подтверждённых данных']);
 assert.equal(techBaseRepairSections(reader(details.detailEn))?.[4].value,'No confirmed data');
 assert.equal(techBaseRepairSections(reader(details.detailRu).replaceAll('\n','\r\n'))?.length,7);
});
test('legacy, malformed, reordered and raw unprojected editorial text are not interpreted as sections',()=>{
 assert.equal(techBaseRepairSections('Legacy DTC text'),null);
 assert.equal(techBaseRepairSections('Применимость: X\nРасшифровка: Y'),null);
 const lines=reader(details.detailRu).split('\n');[lines[0],lines[1]]=[lines[1],lines[0]];
 assert.equal(techBaseRepairSections(lines.join('\n')),null);
 assert.equal(techBaseRepairSections(details.detailRu),null);
});
