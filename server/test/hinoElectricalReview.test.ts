import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {HINO_ELECTRICAL_REVIEW_FILES,J05_NETWORK_SCOPE,J08_HELD_SCOPE,buildHinoElectricalReview,findHinoElectricalReview,summarizeHinoElectricalReview} from '../src/domain/hinoElectricalReview.ts';
const files=new Map(HINO_ELECTRICAL_REVIEW_FILES.map(file=>[file,readFileSync(new URL('../../'+file,import.meta.url),'utf8')]));
const index=buildHinoElectricalReview(files);
test('46 original rows retained in disjoint editorial categories',()=>{
 assert.deepEqual(summarizeHinoElectricalReview(index),{observations:46,categories:{electrical:19,mechanical:4,'monitor-context':2,'network-topology':2,'network-pattern':4,'unresolved-measurement':15},held:16,publicationReady:false,fitmentVerified:false,pinoutVerified:false,serviceLimit:false,routeAuthority:false});
 for(const r of index)assert.deepEqual(r.observation,JSON.parse(files.get(r.file)!)[r.section][r.rowIndex]);
 assert.ok(index.every(r=>!r.publicationReady&&!r.fitmentVerified&&!r.pinoutVerified&&!r.serviceLimit&&!r.routeAuthority));
});
test('historical A09C engine and vehicle controllers are distinct',()=>{
 const scope='A09C workshop manual, November 2008 edition; exact ECU part number unresolved';
 assert.equal(findHinoElectricalReview(index,{scope,ecu:'A09C VEHICLE CONTROL'}).length,3);
 assert.equal(findHinoElectricalReview(index,{scope,ecu:'A09C ENGINE CONTROL'}).length,20);
 assert.equal(findHinoElectricalReview(index,{scope:'A09C',code:'P0335'}).length,0);
 assert.equal(findHinoElectricalReview(index,{scope,ecu:'A09C VEHICLE CONTROL',code:'P0335'}).length,0);
});
test('held EGR/VNT network pattern and unresolved J08E measurements excluded by default',()=>{
 assert.equal(findHinoElectricalReview(index,{scope:J05_NETWORK_SCOPE,code:'U010A'}).length,0);
 const held=findHinoElectricalReview(index,{scope:J05_NETWORK_SCOPE,code:'U010A',includeHeld:true});
 assert.equal(held.length,1);assert.deepEqual(held[0].heldCodes,['U010A','U010C']);
 assert.equal(findHinoElectricalReview(index,{scope:J08_HELD_SCOPE}).length,0);
 assert.equal(findHinoElectricalReview(index,{scope:J08_HELD_SCOPE,includeHeld:true}).length,15);
 assert.ok(index.filter(r=>r.category==='network-topology').every(r=>!r.routeAuthority));
});
test('source changes to unsafe status or incompatible ECU fail closed',()=>{
 const change=(file:string,fn:(d:any)=>void)=>{const copy=new Map(files),d=JSON.parse(copy.get(file)!);fn(d);copy.set(file,JSON.stringify(d));return copy;};
 assert.throws(()=>buildHinoElectricalReview(change(HINO_ELECTRICAL_REVIEW_FILES[2],d=>d.networks[0].publish=true)),/publication flag/);
 assert.throws(()=>buildHinoElectricalReview(change(HINO_ELECTRICAL_REVIEW_FILES[3],d=>d.spec_candidates[0].identity_status='verified')),/unresolved measurement status/);
 assert.throws(()=>buildHinoElectricalReview(change(HINO_ELECTRICAL_REVIEW_FILES[0],d=>d.measurement_observations[0].ecu='UNKNOWN')),/measurement ECU/);
});
