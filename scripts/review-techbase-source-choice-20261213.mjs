import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const run=(path,args=[])=>execFileSync(process.execPath,[fileURLToPath(new URL(path,import.meta.url)),...args],{encoding:'utf8'});
const catalogueFields=['brand','model','stage','source','marketAsRecorded','archiveId'];
const reportFields=['brand','model','observedYear','family','node','code'];
const exact=(row,q,keys)=>keys.every(k=>q[k]===undefined||row[k]===q[k]);
const pick=(rows,q,keys,kind)=>{
 const options=rows.filter(row=>exact(row,q,keys));
 if(!options.length)return {status:'not-found'};
 if(options.length!==1||keys.some(k=>q[k]===undefined))return {status:'select-exact-scope',
   options:options.map(row=>Object.fromEntries(keys.map(k=>[k,row[k]])))};
 return {status:kind,reference:options[0],publishable:false,fitment:'not-established'};
};

export function makeSourceChoice(r7,iveco) {
 const catalogue=r7.filter(r=>Object.hasOwn(r,'stage'));
 const delphi=r7.filter(r=>Object.hasOwn(r,'webCardId'));
 const body=Object.entries(iveco.familyCards).flatMap(([variant,rows])=>rows.map(row=>({...row,variant,brand:'IVECO'})));
 return {
  catalogue,delphi,body,
  choose(q){
   if(q.sourceType==='catalogue'){
    if(q.code!==undefined||q.hex!==undefined||q.fmi!==undefined)return {status:'not-found'};
    return pick(catalogue,q,catalogueFields,'catalogue-reference');
   }
   if(q.sourceType==='delphi-observation'){
    if((q.brand!==undefined&&q.brand!=='Renault Trucks')||q.hex!==undefined||q.fmi!==undefined)return {status:'not-found'};
    return pick(delphi,q,reportFields,'observation-reference');
   }
   if(q.sourceType==='iveco-oem-hex'){
    if((q.brand!==undefined&&q.brand!=='IVECO')||q.code!==undefined||
      (q.hex!==undefined&&(typeof q.hex!=='string'||!/^[0-9A-F]+$/.test(q.hex)))||
      (q.fmi!==undefined&&(typeof q.fmi!=='string'||!/^\d{1,2}$/.test(q.fmi)||Number(q.fmi)>31)))
      return {status:'not-found'};
    return pick(body,{brand:q.brand,variant:q.variant,hex:q.hex,fmiDecimal:q.fmi===undefined?undefined:Number(q.fmi)},
      ['brand','variant','hex','fmiDecimal'],'oem-reference');
   }
   return {status:'select-source-type'};
  },
 };
}

async function verify() {
 const r7=JSON.parse(run('./review-r7-source-boundaries-20261211.mjs',['--json']));
 run('./review-iveco-ibc-variants-20261210.mjs');
 const iveco=JSON.parse(await read('docs/editorial/iveco-ibc2-ibc3-lookup-20261210.json'));
 const review=makeSourceChoice(r7,iveco);
 assert.deepEqual([review.catalogue.length,review.delphi.length,review.body.length],[81,18,148]);
 const count=group=>new Set(group.map(row=>row.source)).size;
 assert.equal(count(review.catalogue),14);
 const similar=new Map();
 for(const entry of review.catalogue){
  const key=JSON.stringify(catalogueFields.filter(k=>k!=='archiveId').map(k=>entry[k]));
  similar.set(key,(similar.get(key)??0)+1);
 }
 const collisions=[...similar.values()].filter(n=>n>1);
 assert.deepEqual([collisions.length,collisions.reduce((a,b)=>a+b,0)],[7,17]);
 let assertions=0;
 const verify=(q,status,ref)=>{
  const result=review.choose(q);
  assert.equal(result.status,status,JSON.stringify(q));
  if(ref) {
   assert.equal(result.publishable,false);
   assert.equal(result.fitment,'not-established');
   assert.deepEqual(result.reference,ref);
  }else assert.ok(!result.reference);
  assertions++;
 };
 for(const row of review.catalogue){
  const q={sourceType:'catalogue',...Object.fromEntries(catalogueFields.map(k=>[k,row[k]]))};
  verify(q,'catalogue-reference',row);
  verify({...q,archiveId:undefined},'select-exact-scope');
  verify({...q,marketAsRecorded:undefined},'select-exact-scope');
  verify({...q,marketAsRecorded:'invented-market'},'not-found');
  verify({...q,code:'MID 128 PSID 162 FMI 2'},'not-found');
 }
 for(const row of review.delphi) {
  const q={sourceType:'delphi-observation',...Object.fromEntries(reportFields.map(k=>[k,row[k]]))};
  verify(q,'observation-reference',row);
  verify({...q,observedYear:undefined},'select-exact-scope');
  verify({...q,observedYear:2010},'not-found');
  verify({...q,brand:'Ford Trucks'},'not-found');
  verify({...q,sourceType:'autocom'},'select-source-type');
 }
 for(const row of review.body) {
  const q={sourceType:'iveco-oem-hex',brand:'IVECO',variant:row.variant,hex:row.hex,fmi:String(row.fmiDecimal)};
  verify(q,'oem-reference',row);
  verify({...q,variant:undefined},'select-exact-scope');
  verify({...q,fmi:undefined},'select-exact-scope');
  verify({...q,fmi:'0x'+row.fmiDecimal.toString(16)},'not-found');
  verify({...q,brand:'Renault Trucks'},'not-found');
  verify({...q,sourceType:'delphi-observation'},'not-found');
 }
 verify({sourceType:'iveco-oem-hex',brand:'IVECO',hex:'22101',fmi:'12'},'select-exact-scope');
 verify({sourceType:'iveco-oem-hex',brand:'IVECO',hex:'22101',fmi:'18',variant:'IBC2'},'not-found');
 verify({sourceType:'iveco-oem-hex',brand:'IVECO',hex:'22101',fmi:'18',variant:'IBC3'},'not-found');
 verify({brand:'Ford Trucks',model:'F-MAX'},'select-source-type');
 verify({sourceType:'delphi-observation'},'select-exact-scope');
 verify({sourceType:'iveco-oem-hex'},'select-exact-scope');
 const svg=await read('docs/illustrations/techbase-source-choice-20261213.svg');
 assert.ok(svg.includes('viewBox="0 0 320 580"'));
 assert.ok(!/<image\b|<script\b|foreignObject/.test(svg));
 console.log(JSON.stringify({catalogue:81,delphiObservation:18,ivecoExact:148,combinedReferences:247,
   selectorCases:assertions,catalogueCollisionGroups:collisions.length,catalogueSources:14,inlineIvecoIllustrations:16,crossVariantExactPairs:3,published:0}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await verify();
