import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const data=JSON.parse(readFileSync(new URL('index.json',import.meta.url),'utf8'));
const k=(s,f)=>s+':'+f;
const index=new Map(), counts=new Map();let tests=0;
const ck=(fn)=>{fn();tests++};
for(const family of data.families) for(const [f,figure,page] of family.keys){
 const key=k(family.spn,f);
 ck(()=>assert(!index.has(key)));
 ck(()=>assert(Number.isInteger(f)&&f>=0&&f<=31));
 ck(()=>assert.equal(page,figure+15));
 index.set(key,{title:family.title,figure,page});
 counts.set(figure,(counts.get(figure)??0)+1);
}
function search(scope,protocol,spn,fmi){
 if(scope!==data.scope||protocol!==data.format||!Number.isInteger(spn))return null;
 if(fmi===undefined){const family=data.families.find(x=>x.spn===spn);return family?{needFmi:true,values:family.keys.map(x=>x[0])}:null;}
 return Number.isInteger(fmi)?index.get(k(spn,fmi))??null:null;
}
for(const {spn,keys} of data.families){
 const result=search(data.scope,data.format,spn);
 ck(()=>assert.deepEqual(result.values,keys.map(x=>x[0])));
 for(const [f,figure,page] of keys){
  ck(()=>assert.equal(search(data.scope,data.format,spn,f)?.page,page));
  ck(()=>assert.equal(search(data.scope,data.format,spn,f)?.figure,figure));
  for(const wrong of ['Delphi','Autocom']) ck(()=>assert.equal(search(data.scope,wrong,spn,f),null));
  for(const wrong of ['sbsp','iabs','mbsp-xbs','trailer-abs']) ck(()=>assert.equal(search(wrong,data.format,spn,f),null));
 }
}
ck(()=>assert.equal(index.size,122));
ck(()=>assert.equal(data.families.length,22));
ck(()=>assert.deepEqual([...counts.values()],[12,11,10,10,11,10,10,10,9,10,9,10]));
for(const [spn,fmi] of [[706,3],[789,13],[791,14],[792,14],[793,14],[797,3],[627,0]])
 ck(()=>assert(search(data.scope,data.format,spn,fmi)));
for(const [spn,fmi] of [[627,32],[627,-1],[789,31],[810,2],[null,1],[790,'4']])
 ck(()=>assert.equal(search(data.scope,data.format,spn,fmi),null));
console.log('PASS',tests,'index checks for',index.size,'exact pairs');
