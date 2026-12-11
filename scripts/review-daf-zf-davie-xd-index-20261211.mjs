// Editor-only check: literal archive locators, neither import nor electrical advice.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const get=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const java='mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/';
const alias={
  as:{family:'DAF_AS_TRONIC_DAVIE_XD',web:'daf-as-tronic-davie-xd',scope:'AS Tronic',system:'КПП',locator:'AS Tronic, печ. 1-2–1-13',format:/^\d{3,4}$/},
  est:{family:'DAF_ZF_INTARDER_EST42',web:'daf-intarder-est42-davie-xd',scope:'Intarder EST42',system:'Ретардер',locator:'раздел 15, печ. 1-2–1-6',format:/^\d{2}-\d{2}$/},
};
const links={
  as:{
    external_inputs:'190 512 513 558 559 561 562 563 595 597 904 1623 3091',
    retarder_engine_context:'520 556 3026 3027 3033 3113',
    gear_selector_and_sensors:'3002 3003 3004 3005 3006 3007 3008 3009 3108 3129 3132',
    modulator_air_and_gear_brake:'3010 3017 3090 3126 3127',
    clutch:'3018 3020 3021 3107 3114 3117 3118 3119 3120 3121 3122 3123 3124',
    reverse_light_relay:'3012',
    pto:'3059 3060 3061 3062 3063 3064',
    speed_supply_and_network:'3022 3098 3110 3111 3112',
  },
  est:{
    air_and_proportional_valves:'11-11 11-12 11-13 19-11 19-12 21-11 21-12',
    indication_and_stop_lamp:'13-11 13-12 13-13 15-11 15-12 16-11 16-12 16-13',
    stalk_input:'18-11 18-12 33-18',
    controller_and_power:'23-16 23-17 71-13 72-16 72-17 84-15',
    coolant_temperature:'32-11 32-13',
    vehicle_network:'31-15 41-19 42-19 43-19 44-15 46-15 47-19 48-19 49-19 51-19 64-19',
  },
};
const [archive,mini,web,doc,svg]=await Promise.all([
 get(java+'DafLegacyZfReference.kt'),get(java+'TruckBulletinCatalog.kt'),
 get('server/src/domain/techbase.ts'),
 get('docs/TECHBASE_DAF_ZF_DAVIE_XD_INDEX_20261211.md'),
 get('docs/illustrations/daf-zf-editorial-navigation-20261211.svg'),
]);
const source=archive.match(/const val SOURCE = "([^"]+)"/)?.[1];
assert.ok(source && source.startsWith('https://'));
assert.ok(mini.includes('+ DafLegacyZfReference.entries +'));
assert.equal([...archive.matchAll(/TruckBulletinCode\(/g)].length,97);
let byFamily={},exact=[];
for(const [id,d] of Object.entries(alias)){
 const sourceRows=archive.split('\n').flatMap((line,index)=>{
   const match=line.match(/^\s*TruckBulletinCode\(BulletinFamily\.([A-Z0-9_]+),"([^"]+)","(?:[^"\\]|\\.)*",SOURCE\),?\s*$/);
   return match?.[1]===d.family?[[match[2],index+1]]:[];
 });
 const cardLine=web.split('\n').find(l=>l.trim().startsWith('{"id":"'+d.web+'"'));
 assert.ok(cardLine,'missing exact web card '+d.web);
 const card=JSON.parse(cardLine.trim().replace(/,$/,''));
 assert.equal(card.audience,'master');assert.equal(card.vehicleMake,null);
 assert.deepEqual(card.models,[d.scope]);assert.equal(card.system,d.system);assert.equal(card.url,source);
 assert.ok(mini.includes(d.family+'(') && doc.includes(d.web));
 const found=new Map(sourceRows);assert.equal(found.size,sourceRows.length);
 const group=new Set();
 for(const [node,codes] of Object.entries(links[id])){
   assert.ok(doc.includes(node),'undocumented editorial node '+node);
   for(const code of codes.split(' ')){
     assert.ok(d.format.test(code)&&found.has(code),'bad literal: '+d.family+' '+code);
     assert.ok(!group.has(code),'duplicate editorial assignment '+code);group.add(code);
     exact.push({family:d.family,code,node,archiveLine:found.get(code),archiveLocator:d.locator,webCardId:d.web,publishable:false});
   }
 }
 assert.equal(group.size,sourceRows.length,'unassigned literal(s) in '+d.family);
 byFamily[id]={rows:group.size,nodes:Object.keys(links[id]).length};
}
assert.deepEqual(byFamily,{as:{rows:60,nodes:8},est:{rows:37,nodes:6}});
assert.equal(new Set(exact.map(x=>x.family+'|'+x.code)).size,97);
assert.ok(exact.every(x=>!['3099','3101','3102','19-13'].includes(x.code)));
assert.ok(exact.some(x=>x.code==='71-13'&&x.family===alias.est.family));
assert.ok(svg.includes('viewBox="0 0 360 670"')&&svg.includes('Не схема подключения'));
assert.ok(!/<image\b|<script\b|foreignObject|https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(svg));
if(process.argv.includes('--json'))console.log(JSON.stringify(exact,null,2));
else console.log(JSON.stringify({byFamily,exactExistingKeys:97,exactWebReferences:2,duplicateKeys:0,newPublishedCards:0,heldForReview:4,illustrations:1}));
