import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const d=read('esc-memory-index.json'), idx=new Map(), pages=new Set(), counts={};
let n=0;const ck=f=>{f();n++};
for(const g of d.families){
 ck(()=>assert.ok(Number.isInteger(g.spn)&&g.title));
 for(const [fmi,fig,page,state] of g.keys){
  const k=g.spn+':'+fmi;
  ck(()=>assert(!idx.has(k)));
  ck(()=>assert(Number.isInteger(fmi)&&fmi>=0&&fmi<=31));
  ck(()=>assert(fig>=40&&fig<=53&&page===fig+15));
  idx.set(k,{page,fig,state});pages.add(page);counts[state]=(counts[state]??0)+1;
 }
}
const find=(scope,ft,spn,fmi)=>scope===d.scope&&ft===d.format&&Number.isInteger(spn)&&Number.isInteger(fmi)?idx.get(spn+':'+fmi)??null:null;
for(const g of d.families)for(const [fmi,fig,page,state] of g.keys){
 ck(()=>assert.deepEqual(find(d.scope,d.format,g.spn,fmi),{fig,page,state}));
 for(const badScope of ['sbsp','iabs','tebs'])ck(()=>assert.equal(find(badScope,d.format,g.spn,fmi),null));
 for(const ft of ['Blink','Autocom','Delphi'])ck(()=>assert.equal(find(d.scope,ft,g.spn,fmi),null));
}
ck(()=>assert.deepEqual(counts,{editorial:17,reserved:59,'nvm-reference':52,'visual-hold':1}));
ck(()=>assert.equal(d.families.length,31));
ck(()=>assert.equal(idx.size,129));ck(()=>assert.equal(pages.size,14));
for(const k of d.unconfirmedKeys)ck(()=>assert(!idx.has(k)));
ck(()=>assert.equal(find(d.scope,d.format,524271,14).state,'visual-hold'));
ck(()=>assert.equal(find(d.scope,d.format,523110,30).state,'reserved'));
ck(()=>assert.equal(find(d.scope,d.format,523110,31).state,'editorial'));
ck(()=>assert.equal(find(d.scope,d.format,524271,6).state,'nvm-reference'));
ck(()=>assert.equal(find(d.scope,d.format,520536,undefined),null));
if(process.argv.includes('--combined')){
 const prev=['index.json','signals-index.json','wheel-ground-index.json'].flatMap(p=>read(p).families.flatMap(f=>f.keys.map(k=>f.spn+':'+k[0])));
 ck(()=>assert.equal(new Set(prev).size,321));
 for(const k of prev)ck(()=>assert(!idx.has(k),k));
 ck(()=>assert.equal(new Set([...prev,...idx.keys()]).size,450));
}
console.log('PASS',n,'checks');
