#!/usr/bin/env node
// Archive crosswalk for editors only. It neither imports nor publishes diagnostics.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const json=p=>JSON.parse(read(p));
const C='server/data/dtc-candidates/',E='server/data/dtc-editorial/';
const packages=['allison-3000-4000-gen4.json','allison-3000-4000-gen5-6.json'];
const editorialFiles=['allison-3000-4000-cards.json','allison-gen56-r6-gap-cards.json'];
const key=r=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code]);
const baseUrl=u=>{const x=new URL(u);x.hash='';return x.href};
const tagged=[
 ['retarder',/^(?:C131[23]|P09(?:89|90)|P273F|P274[23])$/],
 ['thermals_fluid',/^(?:P0218|P070[CD]|P071[123]|P088[AB]|P0897|P218[45])$/],
 ['power_tcm',/^(?:P0562|P060[0-47C]|P0610|P0634|P0642|P065[2789]|P0702|P088[0-3]|P26(?:69|7[01]|8[456]))$/],
 ['inputs_selector',/^(?:P012[23]|P070[38]|P071[AD]|P07CE|P085[DE]|P179[01]|P189[12]|P27B2|P2793)$/],
 ['shaft_speed',/^(?:P071[5-7]|P072[0-2675]|P27B[46])$/],
 ['gear_ratio',/^(?:P0729|P073[1-6]|P076F|P077F|P0894|P1739|P2789)$/],
 ['hydraulic_feedback',/^(?:P084[2378]|P097[013467AB]|P096[0-9]|P0752|P077[67]|P079[67]|P27(?:1[4589]|2[0134789]|30|3[689])|P280[89]|P281[2-5])$/],
 ['converter',/^(?:P0741|P276[1-4])$/],
 ['start_stop_pump',/^(?:P0C2B|P2797|U0287)$/],
 ['communications',/^(?:U0(?:073|074|100|103|291|304|333|400|404|592)|U140[1-3]|P0614|P2637|P2641)$/],
];
const mini=read('mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/CumminsAllisonReference.kt');
const miniUrl=mini.match(/\bALLISON\s*=\s*"(https:[^"]+)"/)?.[1];
assert.ok(miniUrl);
const lite=[...mini.matchAll(/TruckBulletinCode\(BulletinFamily\.ALLISON_3000_4000_GEN5_6,\s*"([^"]+)",\s*"([^"]+)"/g)];
const archive=packages.flatMap((packageName,i)=>{
 const records=json(C+packageName).records;
 assert.equal(records.length,i?153:4);
 if(i){
   assert.deepEqual(records.map(r=>[r.code,r.description]),lite.map(m=>[m[1],m[2]]));
   assert.ok(records.every(r=>baseUrl(r.source)===baseUrl(miniUrl)));
 }
 assert.ok(records.every(r=>r.protocol==='OEM'&&r.make==='ALLISON'&&r.ecu==='TRANSMISSION TCM'&&
  r.variant===(i?'3000/4000 GEN 5/6':'3000/4000 GEN 4')&&r.evidence==='candidate'&&typeof r.locator==='string'));
 return records.map(r=>({...r,packageName}));
});
assert.equal(new Set(archive.map(key)).size,157);
const byKey=new Map(archive.map(r=>[key(r),r]));
const cards=new Map();
for(const file of editorialFiles)for(const c of json(E+file).cards){
 const raw=byKey.get(key(c));
 assert.ok(raw&&!cards.has(key(c)));
 assert.equal(c.package,raw.packageName);assert.equal(c.sourceUrl,raw.source);assert.equal(c.expectedDescription,raw.description);
 assert.ok(c.editorial?.ru?.scope&&c.editorial?.en?.scope&&c.editorial.sourceLocator);
 cards.set(key(c),{...c,file});
}
assert.equal(cards.size,69);
const rows=archive.map(r=>{
 const groups=tagged.filter(([,match])=>match.test(r.code));
 assert.equal(groups.length,1,r.code);
 const card=cards.get(key(r));
 const fields=['location','measurements','wiring','illustrations'];
 const pendingFields=fields.filter(f=>!card?.editorial.ru[f]||!card?.editorial.en[f]);
 return {key:JSON.parse(key(r)),node:groups[0][0],package:r.packageName,source:r.source,locator:r.locator,
  editorialFile:card?E+card.file:null,miniExisting:r.packageName===packages[1],pendingFields,
  verifiedVehicle:null,kind:'editorial_locator'};
});
const research=json('mini-diagnostic/docs/research-data/allison-tcm-r1-20261207.json');
assert.equal(research.publish,false);
const inScope=research.records.filter(r=>!/(?:navistar|paccar|detroit)/i.test(r.scope));
assert.equal(inScope.length,76);
assert.equal(new Set(inScope.map(r=>r.id)).size,inScope.length);
assert.ok(inScope.every(r=>r.publish===false&&r.vehicle_fitment===null&&research.sources[r.source]));
const literalOverlaps=inScope.filter(x=>rows.some(r=>r.key[4]===x.code)).length;
const shared=rows.filter(r=>r.key[3]==='3000/4000 GEN 4'&&rows.some(m=>m.miniExisting&&m.key[4]===r.key[4])).map(r=>r.key[4]);
assert.deepEqual(shared,['P0711','P0712','P0713','P0716']);
const result={publishable:false,total:rows.length,withExistingEditorial:cards.size,withoutEditorial:rows.length-cards.size,
 parkedResearch:inScope.length,researchLiteralOverlaps:literalOverlaps,researchScopeEdges:0,sharedAcrossGenerations:shared,
 archiveByNode:Object.fromEntries(tagged.map(([name])=>[name,rows.filter(x=>x.node===name).length])),
 fieldsMissing:Object.fromEntries(['location','measurements','wiring','illustrations'].map(f=>[f,rows.filter(r=>r.pendingFields.includes(f)).length])),
 correctIllustration:'docs/illustrations/allison-editorial-boundaries-20261211.svg',rows};
assert.match(read(result.correctIllustration),/<svg\b/);
console.log(JSON.stringify(process.argv.includes('--json')?result:{...result,rows:undefined},null,2));
