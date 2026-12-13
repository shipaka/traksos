import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {collectScaniaOpticruiseNavigation} from '../../../server/src/ops/prepareScaniaOpticruiseNavigation.ts';

const dir=new URL('./',import.meta.url), root=new URL('../../../',dir);
const data=JSON.parse(readFileSync(new URL('../eaton-ultrashift-j1587-20261212/index.json',dir),'utf8'));
const daf=JSON.parse(execFileSync(process.execPath,['scripts/review-daf-zf-davie-xd-index-20261211.mjs','--json'],{cwd:fileURLToPath(root),encoding:'utf8'}));
const scania=await collectScaniaOpticruiseNavigation();
const routes={
  'scania-opticruise-issue1':{brand:'Scania',system:'Opticruise',format:'oem-literal',source:'#1034',vehicleModel:null,vehicleYear:null,document:'05:05-02 Issue 1 EN, 1995'},
  'daf-as-tronic-davie-xd':{brand:'DAF/ZF',system:'AS Tronic',format:'davie-xd-literal',source:'#1056',vehicleModel:null,vehicleYear:null,document:'DAVIE XD, AS Tronic'},
  'daf-intarder-est42-davie-xd':{brand:'DAF/ZF',system:'Intarder EST42',format:'davie-xd-pair',source:'#1056',vehicleModel:null,vehicleYear:null,document:'DAVIE XD, раздел 15'},
  'eaton-ultrashift-plus-j1587':{brand:'Eaton',system:'UltraShift PLUS',format:'J1587',source:'#1275',vehicleModel:null,vehicleYear:null,document:data.manual}
};
const records={
 'scania-opticruise-issue1':{},
 'daf-as-tronic-davie-xd':{},
 'daf-intarder-est42-davie-xd':{},
 'eaton-ultrashift-plus-j1587':{}
};
for(const n of scania.nodes)for(const x of n.codes){
 assert.ok(!records['scania-opticruise-issue1'][x.code]);
 records['scania-opticruise-issue1'][x.code]={node:n.id,sourceLocator:x.source.locator,sourceCandidate:x.candidateId,hasFunctionalIllustration:!!x.illustration};
}
for(const x of daf){
 assert.ok(['daf-as-tronic-davie-xd','daf-intarder-est42-davie-xd'].includes(x.webCardId));
 assert.ok(!records[x.webCardId][x.code]);
 records[x.webCardId][x.code]={node:x.node,archiveLocator:x.archiveLocator,archiveLine:x.archiveLine};
}
for(const [fault,generation,kind,id,confirmed,held,,section] of data.rows){
 assert.equal(confirmed.some(x=>held.includes(x)),false);
 for(const fmi of confirmed){
  const key=[data.mid,kind,id,fmi].join(':');
  (records['eaton-ultrashift-plus-j1587'][key]??=[]).push({fault,generation,section});
 }
}
assert.deepEqual(Object.values(records).map(x=>Object.keys(x).length),[64,60,37,122]);
assert.equal(Object.values(records['eaton-ultrashift-plus-j1587']).flat().length,133);
const sort=(a,b)=>a<b?-1:a>b?1:0;
const sorted=Object.fromEntries(Object.entries(records).map(([id,entries])=>[id,Object.fromEntries(Object.entries(entries).sort((a,b)=>sort(a[0],b[0])))]));
const index={status:'editorial_draft_only',publishable:false,fitmentConfirmed:false,routes,records:sorted};
const dst=new URL('routing.json',dir);
const packed=JSON.stringify(index,null,2)+'\n';
if(process.argv.includes('--write'))writeFileSync(dst,packed);
assert.equal(readFileSync(dst,'utf8'),packed,'index must match the exact upstream references');

function lookup({section,format,code,mid,kind,id,fmi,generation}){
 const route=Object.hasOwn(routes,section)?routes[section]:null;
 if(!route)return {state:'choose-family'};
 if(format!==route.format)return {state:'choose-exact-format'};
 const set=sorted[section];
 if(format==='J1587'){
  if(mid!==130||!['PID','SID'].includes(kind)||!Number.isInteger(id)||!Number.isInteger(fmi))
   return {state:'incomplete-format'};
  if(generation!=null&&!['gen1','gen2'].includes(generation))return {state:'choose-generation'};
  const key=[mid,kind,id,fmi].join(':');
  const hits=(set[key]??[]).filter(x=>!generation||!x.generation||x.generation===generation);
  if(!hits.length)return {state:'not-found'};
  if(!generation&&hits.some(x=>x.generation))return {state:'choose-generation',choices:[...new Set(hits.map(x=>x.generation).filter(Boolean))]};
  if(hits.length!==1)return {state:'multiple-source-chapters'};
  return {state:'editorial-match',source:hits[0]};
 }
 const text=typeof code==='string'?code.trim():'';
 return Object.hasOwn(set,text)?{state:'editorial-match',source:set[text]}:{state:'not-found'};
}
const a={section:'scania-opticruise-issue1',format:'oem-literal'};
const b={section:'daf-as-tronic-davie-xd',format:'davie-xd-literal'};
const c={section:'daf-intarder-est42-davie-xd',format:'davie-xd-pair'};
const e={section:'eaton-ultrashift-plus-j1587',format:'J1587',mid:130};
const cases=[
 [{code:'E003'},'choose-family'], [{...a,code:'E003'},'editorial-match'], [{...a,code:'003'},'not-found'], [{...a,code:'E006'},'not-found'],
 [{...b,code:'190'},'editorial-match'], [{...b,code:'71-13'},'not-found'], [{...b,code:'3099'},'not-found'],
 [{...c,code:'71-13'},'editorial-match'], [{...c,code:'7113'},'not-found'], [{...c,code:'19-13'},'not-found'],
 [{...e,format:'J1939',kind:'SID',id:60,fmi:7},'choose-exact-format'],
 [{...e,format:'Autocom',kind:'SID',id:60,fmi:7},'choose-exact-format'],
 [{...e,format:'Delphi',kind:'SID',id:60,fmi:7},'choose-exact-format'],
 [{...e,kind:'SID',id:60,fmi:7},'editorial-match'], [{...e,kind:'PID',id:60,fmi:7},'not-found'],
 [{...e,kind:'SID',id:60},'incomplete-format'], [{...e,mid:3,kind:'SID',id:60,fmi:7},'incomplete-format'],
 [{...e,kind:'SID',id:248,fmi:2},'choose-generation'], [{...e,kind:'SID',id:248,fmi:2,generation:'gen2'},'editorial-match'],
 [{...e,kind:'SID',id:248,fmi:2,generation:'gen3'},'choose-generation'],
 [{...e,kind:'PID',id:190,fmi:3,generation:'gen1'},'not-found'],
 [{...e,kind:'PID',id:190,fmi:3,generation:'gen2'},'editorial-match'],
];
for(const [query,state] of cases)assert.equal(lookup(query).state,state,JSON.stringify(query));
assert.equal(lookup({...e,kind:'SID',id:248,fmi:2,generation:'gen2'}).source.section,'TS4080FC16Gen2');
assert.equal(lookup({...b,code:'190'}).source.node,'external_inputs');
assert.equal(lookup({...c,code:'71-13'}).source.node,'controller_and_power');
const svg=readFileSync(new URL('selection.svg',dir),'utf8');
assert.ok(svg.includes('viewBox="0 0 360 620"')&&!/<image\b|<script\b|foreignObject|href=/.test(svg));
console.log(JSON.stringify({scopedExistingKeys:283,eatonChapterPointers:133,routeGroups:4,tests:cases.length,publication:false}));
