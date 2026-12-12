import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>JSON.parse(readFileSync(new URL(f,import.meta.url),'utf8'));
const d=read('wheel-ground-index.json');
const prior=f=>read(f).families.flatMap(a=>a.keys.map(k=>a.spn+':'+k[0]));
const map=new Map(),pages=new Set();let n=0;const ck=fn=>{fn();n++;};
for(const family of d.families)for(const [f,fig,page] of family.keys){
 const key=family.spn+':'+f;
 ck(()=>assert(!map.has(key)));
 ck(()=>assert(Number.isInteger(f)&&f>=0&&f<=31));
 ck(()=>assert(fig>=25&&fig<=39&&page===15+fig));
 map.set(key,{page,fig,held:d.visualReviewHold.includes(key)});pages.add(page);
}
const search=(scope,format,spn,fmi)=>scope===d.scope&&format===d.format&&Number.isInteger(spn)&&Number.isInteger(fmi)?map.get(spn+':'+fmi)??null:null;
for(const family of d.families)for(const [f,fig,page] of family.keys){
 ck(()=>assert.equal(search(d.scope,d.format,family.spn,f).page,page));
 for(const s of ['sbsp','mbsp-xbs','trailer','iabs'])ck(()=>assert.equal(search(s,d.format,family.spn,f),null));
 for(const w of ['Blink','Autocom','Delphi'])ck(()=>assert.equal(search(d.scope,w,family.spn,f),null));
}
ck(()=>assert.equal(map.size,98));ck(()=>assert.equal(pages.size,15));ck(()=>assert.equal(d.families.length,22));
ck(()=>assert.deepEqual([...map].filter(([,v])=>v.held).map(([k])=>k),['520525:4']));
ck(()=>assert.equal(search(d.scope,d.format,520505,14).page,41));
ck(()=>assert.equal(search(d.scope,d.format,520506,14).page,42));
ck(()=>assert.equal(search(d.scope,d.format,520504,7),null));
ck(()=>assert.equal(search(d.scope,d.format,520528,4),null));
if(process.argv.includes('--combined')){
 const p=[...prior('index.json'),...prior('signals-index.json')];
 ck(()=>assert.equal(new Set(p).size,223));
 for(const k of p)ck(()=>assert(!map.has(k)));
 ck(()=>assert.equal(new Set([...p,...map.keys()]).size,321));
}
console.log('PASS',n,'checks');
