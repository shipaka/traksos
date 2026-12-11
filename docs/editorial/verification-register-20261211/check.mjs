import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const files=JSON.parse(readFileSync(new URL('files.json',import.meta.url),'utf8'));
const git=(...a)=>execFileSync('git',a,{encoding:'utf8'});
const count=(rows,key)=>Object.fromEntries(Object.entries(Object.groupBy(rows,x=>x[key])).map(([k,v])=>[k,v.length]));
const content={},drawings=[];
for(const [pr,f] of Object.entries(files)){
  assert.equal(git('rev-parse',f.head+':'+f.path).trim(),f.blob,'blob identity #'+pr);
  for(const path of f.illustrations){
    const svg=git('show',f.head+':'+path);
    assert.match(svg,/<svg\b/);drawings.push(path);
  }
  const raw=git('show',f.head+':'+f.path);
  if(f.path.endsWith('.json')) content[pr]=JSON.parse(raw);
  else{
    const [header,...lines]=raw.trim().split('\n'),columns=header.split('\t');
    content[pr]=lines.map(l=>Object.fromEntries(columns.map((c,i)=>[c,l.split('\t')[i]])));
  }
}
assert.equal(new Set(drawings).size,11,'illustration files, not illustrated cards');
assert.deepEqual(count(content[1108].rows,'section'),{dsr:11,general:99,'precedent-500':5});
const heater=content[1112];
const amb=Object.entries(heater.linChoices).filter(([,v])=>v.length>1).map(([k])=>k).sort();
assert.deepEqual([heater.can.length,Object.keys(heater.linChoices).length,amb],[59,48,['010','011','090']]);
assert.deepEqual(content[1115].cards.map(x=>x.rows.length),[9,10]);
const links=content[1119].routes.flatMap(x=>x.archiveIds);
assert.deepEqual([content[1119].routes.length,links.length,new Set(links).size],[5,24,15]);
const scoped=[1116,1120,1124].map(n=>new Set(content[n].map(x=>x.spn+'/'+x.fmi)));
assert.deepEqual(scoped.map(x=>x.size),[89,22,84]);
assert.equal(new Set(scoped.flatMap(x=>[...x])).size,195,'numeric overlap in these three slices only');
assert.deepEqual(count(content[1116],'state'),{archive_locator:85,hold_new_edition:4});
assert.deepEqual(count(content[1124],'status'),{existing_exact_key:12,new_editorial_locator:72});
assert.equal(content[1120].filter(x=>x.mmbsp_pdf||x.abs_e_pdf).length,19);
assert.equal(content[1120].filter(x=>x.applicability==='hold_source_wording')[0]?.spn,'812');
console.log(JSON.stringify({verifiedFiles:Object.keys(files).length,illustrationFiles:drawings.length,
  thermoKing:count(content[1108].rows,'section'),airtronic:{can:59,lin:48,ambiguous:amb},
  freightlinerPositions:19,scania:{routes:5,edges:24,existingFacts:15},scopedSpnFmi:[89,22,84],
  publicationReady:0},null,2));
