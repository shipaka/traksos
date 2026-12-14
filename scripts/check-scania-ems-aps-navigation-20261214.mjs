import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';

const path = new URL('../server/data/dtc-candidates/scania-workshop-r1-20261206.json',import.meta.url);
const expectedBlob = 'a05e9ec403ef56af14f5f696ac9248471c6dcf36';
const groups = {
  SCANIA_EMS_RAIL_REF:{p:'EMS',name:'Двигатель · основная группа EMS',size:42},
  SCANIA_EMS_SUPPLY_REF:{p:'EMS',name:'Двигатель · группа питания EMS',size:14},
  SCANIA_EMS_2098_AIR_REF:{p:'EMS',name:'Двигатель · воздух, ветка 2098',size:4},
  SCANIA_EMS_2089_AIR_REF:{p:'EMS',name:'Двигатель · воздух, ветка 2089',size:4},
  SCANIA_EMS_PDE_R6:{p:'EMS',name:'Двигатель · отдельная ветка PDE',size:5},
  SCANIA_EMS_NOX_INFO_R6:{p:'EMS',name:'Двигатель · справочные метки NOx',size:3},
  SCANIA_APS_LEGACY:{p:'APS',name:'Пневматика · подготовка воздуха APS',size:32},
};
const hashBlob=buf=>createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex');
const normalize=code=>typeof code==='string'?code.trim().toUpperCase().replace(/\s+/gu,' '):'';

export function candidateIndex(buf=readFileSync(path)){
  assert.equal(hashBlob(buf),expectedBlob,'Архив изменился: повторить редакционную сверку');
  const raw=JSON.parse(buf).records;
  const rows=raw.flatMap((r,i)=>{
    if(!Object.hasOwn(groups,r.ecu))return [];
    const scope=groups[r.ecu];
    assert.equal(r.make,'SCANIA');
    assert.equal(r.evidence,'candidate');
    assert.equal(r.protocol,'OEM');
    assert.match(r.code,new RegExp('^'+scope.p+' [0-9]+$'));
    assert.equal(r.locator,r.code);
    assert.ok(/^https:\/\//.test(r.source));
    const partNumbers=r.variant.split(' / ');
    assert.ok(partNumbers.every(p=>/^\d{7}$/.test(p)));
    return [{branch:r.ecu,code:r.code,archivePointer:'/records/'+i,
      locator:r.locator,source:r.source,archivePartNumbers:partNumbers,publication:'HOLD'}];
  });
  assert.equal(rows.length,104);
  assert.equal(new Set(rows.map(r=>r.branch+'|'+r.code)).size,rows.length);
  for(const [k,g] of Object.entries(groups))assert.equal(rows.filter(r=>r.branch===k).length,g.size);
  return rows;
}

// This is an offline editorial selector, not a production or diagnostic API.
export function lookup(rows,{code,branch,partNumber}){
  const key=normalize(code);
  if(!/^(EMS|APS) [0-9]+$/.test(key))return {status:'unsupported_format',rows:[]};
  const candidates=rows.filter(r=>r.code===key);
  if(!candidates.length)return {status:'not_in_this_archive',rows:[]};
  if(!branch||!partNumber)return {status:'needs_block_context',branches:[...new Set(candidates.map(r=>r.branch))],rows:[]};
  if(!Object.hasOwn(groups,branch))return {status:'wrong_context',rows:[]};
  const pick=candidates.filter(r=>r.branch===branch&&r.archivePartNumbers.includes(partNumber));
  return {status:pick.length?'editorial_hold':'wrong_context',rows:pick};
}

function verify(){
 const rows=candidateIndex();
 const collisions=new Set();
 let correct=0, wrong=0;
 for(const r of rows){
   const same=rows.filter(x=>x.code===r.code);
   if(same.length>1)collisions.add(r.code);
   assert.equal(lookup(rows,{code:r.code}).status,'needs_block_context');
   assert.equal(lookup(rows,{code:r.code,branch:r.branch}).status,'needs_block_context');
   for(const partNumber of r.archivePartNumbers){
     const result=lookup(rows,{code:r.code,branch:r.branch,partNumber});
     assert.equal(result.status,'editorial_hold');assert.deepEqual(result.rows,[r]);correct++;
   }
   for(const branch of Object.keys(groups)){
     if(same.some(x=>x.branch===branch&&x.archivePartNumbers.includes(r.archivePartNumbers[0])))continue;
     assert.equal(lookup(rows,{code:r.code,branch,partNumber:r.archivePartNumbers[0]}).status,'wrong_context');wrong++;
   }
   assert.equal(lookup(rows,{code:r.code,branch:r.branch,partNumber:'0000000'}).status,'wrong_context');
 }
 for(const code of ['135','SPN 135 FMI 2','Delphi EMS 135','Autocom EMS 135','EMS135','S6 135'])
   assert.equal(lookup(rows,{code}).status,'unsupported_format');
 assert.deepEqual(lookup(rows,{code:'EMS 999999'}),{status:'not_in_this_archive',rows:[]});
 assert.ok(collisions.has('EMS 135')&&collisions.has('EMS 256'));
 assert.equal(lookup(rows,{code:' aps  66 '}).status,'needs_block_context');
 const bad=Buffer.from(readFileSync(path));bad[0]=0;
 assert.throws(()=>candidateIndex(bad),/Архив изменился/);
 const counts={archived:rows.length,collisionKeys:collisions.size,correctContexts:correct,rejectedCrossContexts:wrong,published:0};
 if(process.argv.includes('--index'))console.log(JSON.stringify({source:fileURLToPath(path).split('/server/').at(-1),expectedBlob,counts,
   branches:Object.entries(groups).map(([id,g])=>({id,label:g.name,count:g.size})),
   rows},null,2));
 else console.log('PASS '+JSON.stringify(counts));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)verify();
