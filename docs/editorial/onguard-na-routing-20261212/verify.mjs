import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const here=new URL('./',import.meta.url);
const table=readFileSync(new URL('../onguard-mm1306-2022/reference.tsv',here),'utf8').trimEnd().split('\n');
assert.equal(table.shift(),'spn\tfmi\tnode\tpdf_2018\tpdf_2022\tstate');
const rows=table.map(line=>{
 const [spn,fmi,node,p18,p22,state]=line.split('\t');
 assert.match(spn,/^[1-9]\d{0,6}$/);assert.match(fmi,/^(0|[1-9]\d?)$/);assert.ok(+fmi<=31);
 assert.ok(+p22>=31&&+p22<=41);
 assert.ok(state==='archive_locator'? +p18>=20&&+p18<=29:state==='hold_new_edition'&&!p18&&+p22===38);
 return {spn:+spn,fmi:+fmi,node,archive2018:p18?+p18:null,edition2022:+p22,state};
});
const k=(spn,fmi)=>[spn,fmi].join(':');
const map=new Map(rows.map(x=>[k(x.spn,x.fmi),x]));
assert.equal(map.size,89);assert.equal(new Set(rows.map(x=>x.node)).size,7);
assert.equal(rows.filter(x=>x.state==='archive_locator').length,85);
assert.deepEqual(rows.filter(x=>x.state==='hold_new_edition').map(x=>k(x.spn,x.fmi)).sort(),['516528:2','516529:2','516530:2','516531:12']);
const scope='WABCO_ONGUARD_MM1306_NA';
const edition2018='MM1306-2018-08',edition2022='MM1306-2022-05-v2';
const index={status:'editorial_draft_only',publishable:false,fitmentConfirmed:false,scope,edition2018,edition2022,rows};
const payload=JSON.stringify(index,null,2)+'\n',output=new URL('routing.json',here);
if(process.argv.includes('--write'))writeFileSync(output,payload);
assert.equal(readFileSync(output,'utf8'),payload);
function field(value){return typeof value==='string'&&/^(0|[1-9]\d{0,6})$/.test(value.trim())?Number(value.trim()):null;}
function find(q){
 if(q.scope!==scope)return {state:'choose-exact-radar'};
 if(q.format!=='SPN/FMI')return {state:'format-not-confirmed'};
 if(![edition2018,edition2022].includes(q.edition))return {state:'choose-exact-edition'};
 const spn=field(q.spn),fmi=field(q.fmi);
 if(!spn||fmi===null||fmi>31)return {state:'separate-spn-fmi-required'};
 const row=map.get(k(spn,fmi));
 if(!row)return {state:'no-exact-pair'};
 const page=q.edition===edition2018?row.archive2018:row.edition2022;
 if(page===null)return {state:'no-exact-pair-in-edition'};
 if(row.state==='hold_new_edition')return {state:'held-for-editor',reference:{page,node:row.node},publishable:false};
 return {state:'editorial-source',reference:{page,node:row.node},publishable:false};
}
let checks=0;
function test(query,state,page){
 const result=find(query);
 assert.equal(result.state,state);
 assert.equal(result.reference?.page,page);
 if(result.reference)assert.equal(result.publishable,false);
 checks++;
}
const base={scope,format:'SPN/FMI'};
for(const r of rows){
 const q={...base,spn:String(r.spn),fmi:String(r.fmi)};
 test({...q,edition:edition2018},r.archive2018?'editorial-source':'no-exact-pair-in-edition',r.archive2018??undefined);
 test({...q,edition:edition2022},r.archive2018?'editorial-source':'held-for-editor',r.edition2022);
}
const q={...base,edition:edition2022,spn:'188',fmi:'9'};
test(q,'editorial-source',31);
test({...q,fmi:'19'},'editorial-source',31);
test({...q,fmi:'2'},'no-exact-pair');
test({...q,fmi:''},'separate-spn-fmi-required');
test({...q,spn:'188:9'},'separate-spn-fmi-required');
test({...q,fmi:'32'},'separate-spn-fmi-required');
test({...q,edition:'2022'},'choose-exact-edition');
for(const variant of ['OnGuardALERT','OnGuardMAX','OnGuard EU','ABS E','Bendix Wingman'])test({...q,scope:variant},'choose-exact-radar');
for(const format of ['Autocom','Delphi','OEM'])test({...q,format},'format-not-confirmed');
const svg=readFileSync(new URL('choose-edition.svg',here),'utf8');
assert.ok(svg.includes('viewBox="0 0 360 550"')&&!/<image\b|<script\b|foreignObject|href=/.test(svg));
console.log(JSON.stringify({scopedExistingPairs:89,archivePairs:85,heldPairs:4,checks,publishable:false}));
