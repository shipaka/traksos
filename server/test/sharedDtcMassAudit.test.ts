import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditSharedDtcMass} from '../src/domain/sharedDtcMassAudit.ts';
const source='https://example.org/oem.pdf';
const base={protocol:'J1939',make:'TRUCK',ecu:'ABS',variant:'V1',code:'100:3',description:'Original observation',source,locator:'page 2',evidence:'candidate'};
const pack=(records:unknown[])=>JSON.stringify({schema:1,origin:'Fixture',records});
const card={package:'a.json',protocol:'J1939',make:'TRUCK',ecu:'ABS',variant:'V1',code:'100:3',expectedDescription:'Original observation',sourceUrl:source,titleRu:'Проверяемая запись',titleEn:'Review item',editorial:{sourceLocator:'page 2',ru:{scope:'Только V1',meaning:'Справка',checks:'Сверить ЭБУ',location:null,measurements:null,wiring:null,illustrations:null},en:{scope:'V1 only',meaning:'Reference',checks:'Check ECU',location:null,measurements:null,wiring:null,illustrations:null}}};
test('bulk audit deduplicates exact rows but quarantines conflicting descriptions across packets',()=>{
  const a=auditSharedDtcMass(new Map([['a.json',pack([base,base])],['b.json',pack([{...base,description:'Different observation'},{...base,variant:'V2'}])]]),new Map([['editorial.json',JSON.stringify({schema:1,cards:[card]})]]));
  assert.equal(a.summary.rawRows,4);assert.equal(a.summary.uniqueRows,3);assert.equal(a.summary.uniqueIdentities,2);assert.equal(a.summary.duplicateRows,1);assert.equal(a.summary.conflictingIdentities,1);assert.equal(a.summary.editorialUniqueCandidateIds,1);
  assert.equal(a.queue.filter(x=>x.status==='HOLD_CONFLICT').length,2);assert.equal(a.queue.filter(x=>x.status==='CANDIDATE_ONLY').length,1);assert.ok(a.queue.every(x=>!x.publicationReady));assert.equal(a.summary.readyForPublication,0);
});
test('licence claims and exact editorial drafts are not publication approval',()=>{
  const r={...base,locator:'page 2 CC BY 4.0'};const c={...card,editorial:{...card.editorial,sourceLocator:r.locator}};
  const a=auditSharedDtcMass(new Map([['a.json',pack([r])]]),new Map([['ed.json',JSON.stringify({schema:1,cards:[c]})]]));
  assert.equal(a.summary.licenceClaims,1);assert.equal(a.queue[0].status,'EDITORIAL_RIGHTS_REVIEW');assert.equal(a.queue[0].publicationReady,false);assert.equal(a.summary.readyForPublication,0);
});
test('a malformed source or a stale editorial packet is isolated without hiding valid intake',()=>{
  const inputs=new Map([['a.json',pack([base])],['broken.json','{']]);const invalid={...card,expectedDescription:'wrong'};
  const a=auditSharedDtcMass(inputs,new Map([['stale.json',JSON.stringify({schema:1,cards:[invalid]})]]));
  assert.equal(a.summary.uniqueRows,1);assert.equal(a.candidateFailures.length,1);assert.equal(a.editorialFailures.length,1);assert.equal(a.queue[0].status,'CANDIDATE_ONLY');
  assert.equal(a.queue[0].publicationReady,false);
});

test('measurement and explicit adapter metadata are excluded rather than rejected or counted as DTCs',()=>{
  const a=auditSharedDtcMass(new Map([['measurement.json',JSON.stringify({kind:'measurement_reference_staging',records:[{}]})],['sitrak/manifest.json','{}'],['a.json',pack([base])]]),new Map());
  assert.equal(a.summary.uniqueRows,1);assert.equal(a.candidateFailures.length,0);assert.equal(a.nonIntakeFiles.length,2);
});
