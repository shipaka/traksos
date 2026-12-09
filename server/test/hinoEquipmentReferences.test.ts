import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HINO_EQUIPMENT_FILES,buildHinoEquipmentReferences,findHinoEquipmentReferences,summarizeHinoEquipmentReferences} from '../src/domain/hinoEquipmentReferences.ts';
const files=new Map(HINO_EQUIPMENT_FILES.map(file=>[file,readFileSync(new URL('../../'+file,import.meta.url),'utf8')]));
const index=buildHinoEquipmentReferences(files);
const find=(kind:Parameters<typeof findHinoEquipmentReferences>[1]['kind'],value:string,scope?:string)=>findHinoEquipmentReferences(index,{kind,value,scope});
test('189 source observations retain original identity, source and all non-publication gates',()=>{
 assert.equal(index.length,189);assert.equal(new Set(index.map(r=>r.id)).size,189);
 assert.deepEqual(summarizeHinoEquipmentReferences(index).categories,{ecu:22,component:55,manual:32,calibration:14,system:5,'service-specification':3,bulletin:3,electrical:24,chassis:31});
 assert.ok(index.every(r=>!r.publicationReady&&!r.fitmentVerified&&!r.pinoutVerified&&!r.serviceLimit));
 for(const r of index)if(r.category!=='chassis')assert.deepEqual(r.observation,JSON.parse(files.get(r.sourceFile)!)[r.section][r.rowIndex]);
});
test('literal ECU identifiers do not expand suffixes or equate ECU and vehicle voltage',()=>{
 const rows=find('denso-series','175800-881#');assert.ok(rows.some(r=>r.category==='ecu'&&r.observation.vehicle_voltage===24&&r.observation.ecu_voltage===12));
 assert.equal(find('denso-series','175800-8810').length,0);
 assert.equal(find('part','175800-881#').length,0);
 assert.ok(find('part','89661-37590').some(r=>r.category==='ecu'));
});
test('exact Russian chassis families stay distinct; no powertrain inferred',()=>{
 assert.equal(find('family','300 XZU6').length,5);assert.equal(find('family','300 XZU7').length,6);
 assert.equal(find('family','500 GD').length,5);assert.equal(find('family','500 GH').length,8);
 assert.equal(find('family','500 FM').length,3);assert.equal(find('family','700 FS').length,4);
 const a=find('chassis','GH8JP7G-XHR')[0],b=find('chassis','GH8JP7G-SHR')[0];
 assert.match(String(a.observation.explicitEvidence),/M009DD/);assert.match(String(b.observation.explicitEvidence),/ZF 9S1110/);
 assert.equal(a.observation.engine,undefined);assert.equal(find('chassis','GH8JP7G').length,0);
});
test('manual pointers, historical electrical observations and DLC records do not become verified pinouts',()=>{
 const m=find('manual','S7-HFSE05A')[0];assert.equal(m.observation.market,'Russia');assert.equal(m.pinoutVerified,false);
 assert.equal(find('chassis','FS1E').length,0);
 const old=find('electrical-id','rail-primary')[0];assert.deepEqual(old.observation.ecuTerminals,[19,27,34]);
 assert.equal(find('electrical-id','rail-primary','E13C').length,0);
 assert.ok(find('connector','16-pin DLC').length>0);assert.ok(find('connector','16-pin DLC').every(r=>!r.pinoutVerified));
 assert.ok(find('calibration','S8992-E0401').length>0);assert.equal(find('part','S8992-E0401').length,0);
});
test('missing files and research publication changes fail closed',()=>{
 const changed=new Map(files),file=HINO_EQUIPMENT_FILES.find(f=>f.includes('n04ctf-electrical-r5'))!;
 const d=JSON.parse(changed.get(file)!);d.records[0].publish=true;changed.set(file,JSON.stringify(d));
 assert.throws(()=>buildHinoEquipmentReferences(changed),/Unexpected publication status/);
 changed.delete(file);assert.throws(()=>buildHinoEquipmentReferences(changed),/Missing Hino equipment source/);
});
