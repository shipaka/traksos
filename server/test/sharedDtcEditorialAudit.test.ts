import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {auditEditorialCatalog} from '../src/domain/sharedDtcEditorialAudit.ts';
const root=new URL('../data/',import.meta.url);
const readJson=(p:string)=>JSON.parse(readFileSync(new URL(p,root),'utf8'));
const names=['allison-3000-4000-cards.json','mercedes-gsii-gs7-valves-position-cards.json','mercedes-legacy-psm-bs-cards.json'];
const docs=names.map(n=>readJson('dtc-editorial/'+n));
const packages=new Map<string,string>();
for(const doc of docs)for(const card of doc.cards)if(!packages.has(card.package))
 packages.set(card.package,readFileSync(new URL('dtc-candidates/'+card.package,root),'utf8'));
test('real editorial data keeps GS and BS and several Allison variants distinct',()=>{
 const r=auditEditorialCatalog(new Map(names.map((n,i)=>[n,docs[i]])),packages);
 assert.equal(r.publication,'none');
 assert.equal(r.manualRightsAndApplicabilityReview,true);
 assert.equal(r.checkedPackets,3);
 assert.deepEqual(r.invalidPackets,[]);
 assert.equal(r.checkedRows,243);
 assert.ok(r.groups.some(g=>g.ecu==='GS'&&g.protocol==='OEM'));
 assert.ok(r.groups.some(g=>g.ecu==='BS'&&g.protocol==='OEM'&&g.sourceReview>0));
 assert.ok(r.groups.filter(g=>g.make.includes('ALLISON')).length>1);
 assert.ok(r.groups.every(g=>g.illustrations<=g.uniqueCodes));
});
test('exact copies, conflicting guidance, invalid source and a link-only check are distinct',()=>{
 const a=structuredClone(docs[0].cards[0]),b=structuredClone(docs[0].cards[1]),c=structuredClone(docs[0].cards[2]);
 const changed=structuredClone(b);changed.editorial.ru.checks='Учебный текст другой версии.';
 c.editorial.ru.checks='https://example.invalid/fixture';
 const wrong=structuredClone(a);wrong.expectedDescription+=' changed';
 const p=(...cards:unknown[])=>({schema:1,cards});
 const r=auditEditorialCatalog(new Map([['a.json',p(a,b,c)],['b.json',p(a,changed)],['failed.json',p(wrong)]]),packages);
 assert.equal(r.distinctExactCodes,3);
 assert.equal(r.checkedRows,5);
 assert.equal(r.invalidPackets[0].packet,'failed.json');
 assert.deepEqual(r.overlaps.map(o=>o.kind),['copy','needs_compare']);
 assert.equal(r.groups.reduce((n,g)=>n+g.missingChecks,0),1);
 assert.equal(r.groups.reduce((n,g)=>n+g.withoutCatalogDiagram,0),3);
 assert.equal(r.publication,'none');
});

test('targeted review points to exact BS rows without mixing GS or treating a diagram hint as evidence',()=>{
 const packets=new Map(names.map((n,i)=>[n,docs[i]]));
 const scope={make:'MERCEDES-BENZ',ecu:'BS',variant:'MB_LEGACY_BS',protocol:'OEM'};
 const oldBinding={recordId:JSON.stringify(['OEM','MERCEDES-BENZ',JSON.stringify(['BS','MB_LEGACY_BS']),'4340']),
  recordRevision:'a'.repeat(64),applicabilityId:'old',id:'example',version:'old-version'};
 const r=auditEditorialCatalog(packets,packages,[oldBinding],scope);
 assert.ok(r.selected?.length);
 assert.ok(r.selected.every(c=>c.scope.ecu==='BS'&&c.scope.variant===scope.variant));
 assert.equal(r.selected.find(c=>c.scope.code==='4340')?.matchingDiagramRecordId,true);
 for(const code of ['4340','4346','4348']){
  const row: NonNullable<ReturnType<typeof auditEditorialCatalog>['selected']>[number] | undefined =
   r.selected.find(c=>c.scope.code===code);
  assert.equal(row?.reason,'source_review');
  assert.equal(row?.diagramApplicability,'not_verified');
  assert.ok(row?.sources[0]?.locator);
 }
 assert.deepEqual(auditEditorialCatalog(packets,packages,[],{...scope,variant:'absent'}).selected,[]);
 assert.equal(auditEditorialCatalog(packets,packages).selected,undefined);
});

test('KamAZ exact-code audit does not substitute other FMI, ECU or variant',()=>{
 const name='kamaz-m240-cards.json', packet=readJson('dtc-editorial/'+name);
 const inputs=new Map<string,string>();
 for(const card of packet.cards)if(!inputs.has(card.package))
  inputs.set(card.package,readFileSync(new URL('dtc-candidates/'+card.package,root),'utf8'));
 const packets=new Map<string,unknown>([[name,packet]]);
 const scope={protocol:'J1939',make:'KAMAZ',ecu:'ABIT M240 REFERENCE',variant:'AEC 07.05.119 2018-04-11',code:'641:2'};
 const result=auditEditorialCatalog(packets,inputs,[],scope);
 assert.deepEqual(result.invalidPackets,[]);
 assert.equal(result.selected?.length,1);
 assert.deepEqual(result.selected?.[0]?.scope,scope);
 assert.equal(result.selected?.[0]?.diagramApplicability,'not_verified');
 assert.equal(result.selected?.[0]?.matchingDiagramRecordId,false);
 assert.equal(result.publication,'none');
 assert.deepEqual(auditEditorialCatalog(packets,inputs,[],{...scope,code:'641:0'}).selected,[]);
 assert.deepEqual(auditEditorialCatalog(packets,inputs,[],{...scope,variant:'another revision'}).selected,[]);
 assert.deepEqual(auditEditorialCatalog(packets,inputs,[],{...scope,ecu:'another ECU'}).selected,[]);
 assert.throws(()=>auditEditorialCatalog(packets,inputs,[],{...scope,protocol:undefined}),/exact protocol/);
});
