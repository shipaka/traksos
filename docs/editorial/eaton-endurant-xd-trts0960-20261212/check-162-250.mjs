import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const d=JSON.parse(readFileSync(new URL('index-162-250.json',import.meta.url),'utf8'));
let n=0;const ck=f=>{f();n++};
const byFc=new Map(),byPair=new Map(),groups=new Set();
for(const c of d.chapters){
 ck(()=>assert(Number.isInteger(c.fc)&&c.fc>=162&&c.fc<=250&&!byFc.has(c.fc)));
 ck(()=>assert(Number.isInteger(c.spn)&&c.spn!==c.fc&&c.chapterSourceAddress===3));
 ck(()=>assert.equal(c.locator,'TS0960FC'+c.fc));
 ck(()=>assert.match(c.chapterRev,/^\w+ 20\d\d - [A-Z]$/));
 ck(()=>assert.ok(c.title&&c.group&&c.fmi.length&&c.fmi.length===new Set(c.fmi).size));
 byFc.set(c.fc,c);groups.add(c.group);
 for(const f of c.fmi){
  const key=c.spn+':'+f;
  ck(()=>assert(Number.isInteger(f)&&f>=0&&f<=31));
  ck(()=>assert(!byPair.has(key),key));
  byPair.set(key,c);
 }
}
const route=(scope,indicator,{fc,spn,fmi,sa}={})=>{
 if(scope!==d.scope||(sa!=null&&sa!==3))return null;
 if(indicator==='EATON_FC'&&Number.isInteger(fc)){
  const hit=byFc.get(fc)??null;
  return spn==null&&fmi==null?hit:hit&&hit.spn===spn&&hit.fmi.includes(fmi)?hit:null;
 }
 if(indicator==='SPN_FMI'&&sa===3&&Number.isInteger(spn)&&Number.isInteger(fmi))
  return byPair.get(spn+':'+fmi)??null;
 return null;
};
for(const c of d.chapters){
 ck(()=>assert.equal(route(d.scope,'EATON_FC',{fc:c.fc,sa:3}),c));
 ck(()=>assert.equal(route(d.scope,'EATON_FC',{fc:c.fc}),c));
 for(const wrong of ['hd','ultrashift','autocom','delphi']) ck(()=>assert.equal(route(wrong,'EATON_FC',{fc:c.fc,sa:3}),null));
 for(const fmi of c.fmi){
  ck(()=>assert.equal(route(d.scope,'SPN_FMI',{spn:c.spn,fmi,sa:3}),c));
  ck(()=>assert.equal(route(d.scope,'EATON_FC',{fc:c.fc,spn:c.spn,fmi,sa:3}),c));
  ck(()=>assert.equal(route(d.scope,'SPN_FMI',{spn:c.spn,fmi,sa:0}),null));
  ck(()=>assert.equal(route(d.scope,'EATON_FC',{fc:c.fc,spn:c.spn+1,fmi,sa:3}),null));
  ck(()=>assert.equal(route(d.scope,'SPN_FMI',{spn:c.spn,fmi}),null));
 }
}
ck(()=>assert.equal(byFc.size,38));ck(()=>assert.equal(byPair.size,150));ck(()=>assert.equal(groups.size,6));
const hold=byFc.get(215);
ck(()=>assert.deepEqual(hold.chapterOnly,[14,20,21,31]));
ck(()=>assert.equal(hold.status,'editorial-difference'));
ck(()=>assert.equal(hold.fmi.length,10));
ck(()=>assert.equal(route(d.scope,'EATON_FC',{fc:215}),hold));
for(const fmi of hold.chapterOnly){
 ck(()=>assert.equal(route(d.scope,'SPN_FMI',{spn:37,fmi,sa:3}),null));
 ck(()=>assert.equal(route(d.scope,'EATON_FC',{fc:215,spn:37,fmi,sa:3}),null));
}
ck(()=>assert.equal(route(d.scope,'SPN_FMI',{spn:37,fmi:17,sa:3})?.fc,215));
ck(()=>assert.equal(route(d.scope,'EATON_FC',{fc:255}),null));
if(process.argv.includes('--combined')){
 const prev=JSON.parse(readFileSync(new URL('index-100-161.json',import.meta.url),'utf8'));
 const prior=prev.chapters.flatMap(c=>c.fmi.map(f=>c.spn+':'+f));
 ck(()=>assert.equal(new Set(prior).size,126));
 for(const k of prior)ck(()=>assert(!byPair.has(k),k));
 for(const c of prev.chapters)ck(()=>assert(!byFc.has(c.fc)));
 ck(()=>assert.equal(new Set([...prior,...byPair.keys()]).size,276));
}
console.log('PASS',n,'checks',byFc.size,'chapters',byPair.size,'exact pairs');
