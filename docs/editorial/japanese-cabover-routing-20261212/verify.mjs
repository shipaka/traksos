import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const here=new URL('./',import.meta.url),cwd=fileURLToPath(new URL('../../../',here));
const source=(script,flag)=>JSON.parse(execFileSync(process.execPath,[script,flag],{cwd,encoding:'utf8'}));
const isuzu=source('scripts/review-isuzu-elf-dtc-crosswalk-20261211.mjs','--editorial-json');
const fuso=source('scripts/review-fuso-canter-crosswalk.mjs','--json');
const hino=JSON.parse(readFileSync(new URL('../hino-300-au-applicability-20261212/index.json',here),'utf8'));
assert.equal(fuso.publishable,false);assert.equal(fuso.confirmedVehicleLinks,0);
assert.equal(hino.status,'editorial_draft_only');assert.equal(hino.market,'AU');
assert.deepEqual(hino.crosswalks,{autocom:null,delphi:null,spn_fmi:null});
const definitions=[
 ['Isuzu ELF','4JJ1 E4','dtc-printed',null,'#1054'],
 ['Isuzu ELF','4JJ1 E5','dtc-printed',null,'#1054'],
 ['Fuso Canter','4M50 TWDE0926','dtc-printed',null,'#1062'],
 ['Fuso Canter','4P10 13E','dtc-printed',null,'#1062'],
 ['Hino 300','au-2026-hybrid','variant-code','AU','#1269'],
 ['Hino 300','au-crew-book-0319','variant-code','AU','#1269'],
 ['Hino 300','au-my20-crew-chassis','variant-code','AU','#1269']
];
const key=(brand,edition)=>JSON.stringify([brand,edition]);
const routes=new Map(definitions.map(([family,edition,format,market,source])=>[key(family,edition),{family,edition,format,market,source,items:new Map()}]));
const put=(family,edition,code,value)=>{
 const route=routes.get(key(family,edition));assert.ok(route);
 (route.items.get(code)??route.items.set(code,[]).get(code)).push(value);
};
for(const x of isuzu.index){
 const [,,,literal]=x.priorId.split(':');
 assert.ok(literal&&['e4','e5'].includes(x.edition));
 put('Isuzu ELF','4JJ1 '+x.edition.toUpperCase(),literal,{node:x.nodeId,group:x.route,archiveId:x.priorId,archiveLine:x.priorArchiveLine});
}
for(const x of fuso.rows){
 assert.equal(x.vehicleApplicability,null);
 const edition=x.edition==='4M50'?'4M50 TWDE0926':x.edition==='4P10'?'4P10 13E':null;
 assert.ok(edition);
 put('Fuso Canter',edition,x.key[4],{node:x.node,scope:x.miniFamily,locator:x.locator,illustration:x.illustration,restricted:!!x.restriction});
}
for(const x of hino.variants){
 assert.ok(hino.cards[x.card]&&x.source_column>0);
 assert.equal(hino.cards[x.card].wiring,null);
 put('Hino 300',x.era,x.code,{kind:'electrical-reference',card:x.card,locator:x.source,column:x.source_column});
}
for(const x of hino.chassis_drawings){
 assert.equal(x.electrical_card,null);
 put('Hino 300',x.era,x.code,{kind:'chassis-only',drawing:x.drawing,locator:x.source});
}
const sort=(a,b)=>a<b?-1:a>b?1:0;
const materialCount=[...routes.values()].map(s=>s.items.size);
assert.equal(materialCount[0]+materialCount[1],133);
assert.deepEqual(materialCount.slice(2),[61,67,6,5,6]);
assert.equal([...routes.values()].flatMap(r=>[...r.items.values()]).flat().length,284);
const pack={
 status:'editorial_draft_only',publishable:false,fitmentConfirmed:false,
 manualGaps:{isuzuArchiveWithoutLink:75,isuzuManyNodes:6,fusoUnlinkedMarketRows:30,fusoRestrictedRows:7,hinoBlockedVariants:6},
 routes:[...routes.values()].map(({items,...d})=>({...d,items:Object.fromEntries([...items].sort((a,b)=>sort(a[0],b[0])))}))
};
const payload=JSON.stringify(pack,null,2)+'\n',output=new URL('routing.json',here);
if(process.argv.includes('--write'))writeFileSync(output,payload);
assert.equal(readFileSync(output,'utf8'),payload);
function find({family,edition,format,market,code}){
 const scope=routes.get(key(family,edition));
 if(!scope)return 'choose-exact-edition';
 if(scope.market&&scope.market!==market)return 'choose-exact-market';
 if(scope.format!==format)return 'format-not-confirmed';
 const literal=typeof code==='string'?code.trim():'';
 const matches=scope.items.get(literal);
 if(!matches)return 'not-found-no-fallback';
 if(matches.length>1)return 'editorial-node-choices';
 if(matches[0].restricted)return 'moderation-required';
 if(matches[0].kind==='chassis-only')return 'chassis-only';
 if(matches[0].kind==='electrical-reference')return 'editorial-electrical-reference';
 return 'editorial-node';
}
let checks=0;
function test(query,state){assert.equal(find(query),state,JSON.stringify(query));checks++;}
for(const r of routes.values()){
 const baseline={family:r.family,edition:r.edition,format:r.format,market:r.market};
 for(const [code,rows] of r.items){
  const expect=rows.length>1?'editorial-node-choices':rows[0].restricted?'moderation-required':rows[0].kind==='chassis-only'?'chassis-only':rows[0].kind==='electrical-reference'?'editorial-electrical-reference':'editorial-node';
  test({...baseline,code},expect);
 }
 const sample=r.items.keys().next().value;
 test({...baseline,code:sample,edition:null},'choose-exact-edition');
 test({...baseline,code:sample,format:'Autocom'},'format-not-confirmed');
 test({...baseline,code:sample,format:'Delphi'},'format-not-confirmed');
 test({...baseline,code:sample,format:'SPN:FMI'},'format-not-confirmed');
 if(r.market)test({...baseline,code:sample,market:'JP'},'choose-exact-market');
}
test({family:'Fuso Canter',edition:'4M50 TWDE0926',format:'dtc-printed',code:'P0202'},'moderation-required');
test({family:'Fuso Canter',edition:'4M50 TWDE0926',format:'dtc-printed',code:'0202'},'not-found-no-fallback');
test({family:'Fuso Canter',edition:'4P10 13E',format:'dtc-printed',code:'2900-9'},'moderation-required');
test({family:'Fuso Canter',edition:'4P10 13E',format:'dtc-printed',code:'2900'},'not-found-no-fallback');
test({family:'Hino 300',edition:'au-crew-book-0319',format:'variant-code',market:'AU',code:'XZU730-QKFQTQ3'},'not-found-no-fallback');
test({family:'Hino 300',edition:'au-my20-crew-chassis',format:'variant-code',market:'AU',code:'XZU720R-ZKTMSQ3'},'chassis-only');
test({family:'Hino 300',edition:'au-crew-book-0319',format:'variant-code',market:'AU',code:'XZU720R-ZKTMSQ3'},'not-found-no-fallback');
test({family:'Hino 300',edition:'au-crew-book-0319',format:'variant-code',market:'AU',code:'616'},'not-found-no-fallback');
const svg=readFileSync(new URL('choose-source.svg',here),'utf8');
assert.ok(svg.includes('viewBox="0 0 360 620"')&&!/<image\b|<script\b|foreignObject|href=/.test(svg));
console.log(JSON.stringify({scopedExistingKeys:278,editorialPointers:284,routes:7,checks,publishable:false}));
