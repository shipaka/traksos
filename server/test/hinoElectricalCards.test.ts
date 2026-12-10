import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ELECTRICAL_FILE,MEASUREMENT_FILE,N04C_VARIANT,E13C_VARIANT,buildHinoElectricalCards,findHinoElectricalCards,summarizeHinoElectricalCards} from '../src/domain/hinoElectricalCards.ts';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const er=read(ELECTRICAL_FILE),mr=read(MEASUREMENT_FILE),index=buildHinoElectricalCards(er,mr);
test('all 24 electrical and 37 measurement source rows retained without double counting cards',()=>{
 assert.deepEqual(summarizeHinoElectricalCards(index),{cards:36,electricalRows:24,measurementRows:37,crosswalkRows:25,held:3,n04c:30,e13c:6,publicationReady:false,fitmentVerified:false,pinoutVerified:false,serviceLimit:false});
 assert.equal(new Set(index.flatMap(r=>r.measurements.map(x=>x.id))).size,37);
 for(const r of index){if(r.electricalId)assert.deepEqual(r.electricalRow,JSON.parse(er).records.find((x:any)=>x.id===r.electricalId));for(const m of r.measurements)assert.deepEqual(m.observation,JSON.parse(mr).records[m.rowIndex]);}
 assert.ok(index.every(r=>!r.publicationReady&&!r.fitmentVerified&&!r.pinoutVerified&&!r.serviceLimit));
});
test('shared terminal is not a unique component, and E13C gets no N04C terminals',()=>{
 const found=findHinoElectricalCards(index,{variant:N04C_VARIANT,terminal:27});
 assert.deepEqual(found.map(r=>r.electricalId).sort(),['rail-primary','rail-secondary','sensor-supply']);
 assert.equal(findHinoElectricalCards(index,{variant:E13C_VARIANT,terminal:27}).length,0);
 assert.equal(findHinoElectricalCards(index,{variant:'N04C',terminal:27}).length,0);
 assert.ok(index.filter(r=>r.variant===E13C_VARIANT).every(r=>r.terminalNamespace==='none'));
});
test('throttle unit conflict and both pedal angle observations held by default',()=>{
 assert.deepEqual(index.filter(r=>r.reviewStatus==='held').map(r=>r.electricalId),['intake-throttle','pedal-main','pedal-secondary']);
 assert.equal(findHinoElectricalCards(index,{variant:N04C_VARIANT,terminal:61}).length,0);
 assert.equal(findHinoElectricalCards(index,{variant:N04C_VARIANT,terminal:61,includeHeld:true}).length,1);
});
test('crosswalk fails closed on changed source or terminal, missing row and publication flag',()=>{
 const change=(raw:string,f:(d:any)=>void)=>{const d=JSON.parse(raw);f(d);return JSON.stringify(d);};
 assert.throws(()=>buildHinoElectricalCards(er,change(mr,d=>d.records[0].locator='printed p.99')),/source\/scope mismatch/);
 assert.throws(()=>buildHinoElectricalCards(er,change(mr,d=>d.records[0].signal='PCR1 (99)')),/terminal mismatch/);
 assert.throws(()=>buildHinoElectricalCards(er,change(mr,d=>d.records.shift())),/Missing or reused/);
 assert.throws(()=>buildHinoElectricalCards(change(er,d=>d.records[0].publish=true),mr),/publication flag/);
});
