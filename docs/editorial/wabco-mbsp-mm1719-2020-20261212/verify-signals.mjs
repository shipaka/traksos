import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const d=read('signals-index.json');
const map=new Map(), pages=new Set();
let checks=0;const ck=fn=>{fn();checks++;};
for(const f of d.families)for(const [m,figure,page] of f.keys){
 const key=f.spn+':'+m;
 ck(()=>assert(!map.has(key)));
 ck(()=>assert(page>=28&&page<=39&&figure===page-15));
 ck(()=>assert(Number.isInteger(m)&&m>=0&&m<=31));
 map.set(key,{figure,page,alternatives:d.ambiguous[key]?.options??[]});pages.add(page);
}
function search(scope,format,spn,fmi){
 if(scope!==d.scope||format!==d.format||!Number.isInteger(spn))return null;
 if(fmi===undefined)return d.families.find(x=>x.spn===spn)?.keys.map(x=>x[0])??null;
 return Number.isInteger(fmi)?map.get(spn+':'+fmi)??null:null;
}
for(const f of d.families){
 ck(()=>assert.deepEqual(search(d.scope,d.format,f.spn),f.keys.map(x=>x[0])));
 for(const [m,,page] of f.keys){
  ck(()=>assert.equal(search(d.scope,d.format,f.spn,m)?.page,page));
  for(const wrong of ['sbsp','mbsp-xbs','trailer','iabs'])ck(()=>assert.equal(search(wrong,d.format,f.spn,m),null));
  for(const wrong of ['Delphi','Autocom','Blink'])ck(()=>assert.equal(search(d.scope,wrong,f.spn,m),null));
 }
}
for(const [key,value] of Object.entries(d.ambiguous)){
 const [s,m]=key.split(':').map(Number), hit=search(d.scope,d.format,s,m);
 ck(()=>assert.equal(hit.figure,value.figure));ck(()=>assert.equal(hit.alternatives.length,2));
}
ck(()=>assert.equal(map.size,101)); ck(()=>assert.equal(pages.size,12));ck(()=>assert.equal(d.families.length,24));
for(const [s,m] of [[627,0],[1068,31],[1807,-1],[520504,'2'],[999999,0]])
 ck(()=>assert.equal(search(d.scope,d.format,s,m),null));
if(process.argv.includes('--combined')){
 const a=read('index.json');
 const previous=a.families.flatMap(f=>f.keys.map(k=>f.spn+':'+k[0]));
 ck(()=>assert.equal(new Set(previous).size,122));
 for(const k of previous)ck(()=>assert(!map.has(k)));
}
console.log('PASS',checks,'checks');
