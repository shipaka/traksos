// Editorial dry-run: verify references, not a diagnostic database import.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const get=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const k='mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/';
const [raw,mini,menu,web,svg,guide]=await Promise.all([
 get('mini-diagnostic/docs/renault-ford-bmc-r7-20261207.json'),get(k+'IvecoRenaultReference.kt'),
 get(k+'TruckBulletinCatalog.kt'),get('server/src/domain/techbase.ts'),
 get('docs/illustrations/r7-renault-ford-bmc-editorial-routing-20261211.svg'),
 get('docs/TECHBASE_R7_RENAULT_FORD_BMC_SOURCE_BOUNDARIES_20261211.md'),
]);
const archive=JSON.parse(raw);
assert.equal(archive.schema,'research-only-v1');assert.equal(archive.publication,false);
const expected={
 renLong:['Renault Trucks','global_catalogue',5],renConstruction:['Renault Trucks','global_catalogue',5],
 renDistribution:['Renault Trucks','global_catalogue',5],ren2027:['Renault Trucks','announcement_2027',4],
 renHistory:['Renault Trucks','external_coverage_only',12],
 fordRU:['Ford Trucks','ru_archival_specification',1],fordRoad:['Ford Trucks','ru_archival_catalogue',4],
 fordTractor:['Ford Trucks','ru_archival_catalogue',2],fordIndex:['Ford Trucks','external_coverage_only',29],
 fordGen2:['Ford Trucks','global_gen2_catalogue',2],
 bmcIndex:['BMC','tr_catalogue',8],bmcDelivery:['BMC','tr_delivery_example',1],
 bmc1846:['BMC','eu_legacy_brochure',2],bmc3540:['BMC','export_legacy_brochure',1],
};
const linked=[];const counted={};const byMake={};
for(const row of archive.rows){
 const [brand,lane]=expected[row.source]??[];
 assert.equal(row.brand,brand);assert.ok(lane&&row.id&&row.model&&row.market);
 assert.equal(row.status,'RESEARCH_CANDIDATE');assert.equal(row.ecuObserved,false);assert.equal(row.routeVerified,false);
 assert.ok(archive.sources[row.source]?.locator&&guide.includes(row.source));
 counted[row.source]=(counted[row.source]??0)+1;
 byMake[brand]=(byMake[brand]??0)+1;
 linked.push({archiveId:row.id,brand,model:row.model,stage:lane,source:row.source,
   locator:archive.sources[row.source].locator,marketAsRecorded:row.market,publishable:false});
}
for(const [source,[,,num]] of Object.entries(expected))assert.equal(counted[source],num);
assert.deepEqual(byMake,{'Renault Trucks':31,'Ford Trucks':38,BMC:12});
const distinctBuildLead=(model)=>linked.filter(x=>x.model===model);
assert.equal(distinctBuildLead('F-MAX').length,3);assert.equal(new Set(distinctBuildLead('F-MAX').map(x=>x.stage)).size,3);
assert.equal(distinctBuildLead('Cargo 1848T').length,2);assert.equal(distinctBuildLead('TGR 1846 Standard Roof').length,2);
const scopes={128:['RENAULT_PREMIUM_DXI11_2009_ENGINE_OBS','engine',4],136:['RENAULT_PREMIUM_2009_EBS_BASIC_OBS','ebs-basic',12],
 185:['RENAULT_PREMIUM_2009_AIR_DRYER_OBS','air-dryer',2]};
const cardId='renault-premium-dxi-2009-delphi-report';
const cardLine=web.split('\n').find(l=>l.trim().startsWith('{"id":"'+cardId+'"'));
assert.ok(cardLine);const card=JSON.parse(cardLine.trim().replace(/,$/,''));
const report=archive.sources.renReport;
assert.equal(card.url,report.url);assert.deepEqual(card.models,['Premium']);assert.equal(card.audience,'master');assert.equal(card.vehicleMake,'Renault');
assert.ok(menu.includes('+ IvecoRenaultReference.entries +'));
const exact=new Map([...mini.matchAll(/TruckBulletinCode\(BulletinFamily\.(RENAULT_\w+),"([^"]+)","(?:[^"\\]|\\.)*","([^"]+)"\)/g)]
 .map(([,family,key,url])=>[family+'|'+key,url]));
assert.equal(exact.size,18);
const checked=new Map();
for(const item of archive.observations){
 const [family,node]=scopes[item.mid]??[];
 const code=`MID ${item.mid} ${item.identifierType} ${item.identifier} FMI ${item.fmi}`;
 assert.ok(family && guide.includes(node) && item.scope.startsWith('Premium DXi 2009;'));
 assert.equal(item.source,'renReport');assert.equal(item.status,'THIRD_PARTY_CASE_OBSERVATION');
 assert.equal(item.publish,false);assert.equal(item.transportUnverified,true);
 assert.ok(Number.isInteger(item.printedPage)&&item.printedPage>=1&&item.printedPage<=4);
 const key=family+'|'+code;
 assert.equal(exact.get(key),report.url);assert.ok(!checked.has(key));checked.set(key,item.mid);
 linked.push({archiveId:item.id,brand:'Renault Trucks',model:'Premium DXi',observedYear:2009,node,family,code,
   source:item.source,sourcePrintedPage:item.printedPage,webCardId:cardId,publishable:false});
}
for(const [mid,[,,n]] of Object.entries(scopes))assert.equal([...checked.values()].filter(x=>x===+mid).length,n);
assert.equal(linked.length,99);assert.equal(new Set(linked.map(x=>x.archiveId)).size,99);
assert.equal(archive.components.length,4);assert.ok(archive.components.every(x=>x.hardwareIdentityUnverified));
assert.equal(archive.cards.length,14);assert.equal(archive.conflicts.length,6);
assert.ok(svg.includes('viewBox="0 0 360 690"')&&svg.includes('Не схема подключения'));
assert.ok(!/<image\b|<script\b|foreignObject|https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(svg));
if(process.argv.includes('--json'))console.log(JSON.stringify(linked,null,2));
else console.log(JSON.stringify({catalogueLocators:byMake,reportLocators:{128:4,136:12,185:2},total:99,webReportCards:1,
 duplicateReferenceIds:0,componentLeadsHeld:4,triageCardsHeld:14,conflictNotes:6,published:0}));
