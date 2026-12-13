import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {routeEndurant} from './lookup.mjs';
const matrix=JSON.parse(readFileSync(new URL('./matrix.json',import.meta.url),'utf8'));
const data=readFileSync(new URL('../../../'+matrix.archive.path,import.meta.url));
const sha=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
assert.equal(sha,matrix.archive.blob,'archive has changed; recheck the content before reusing this index');
function validate(matrix,archive,route,a){
 const code=Array.from(archive.matchAll(/^\s*group\((\d+),(\d+),"[^"]+",([\d,]+)\),?\s*$/gm))
  .map(x=>[Number(x[1]),Number(x[2]),x[3].split(',').map(Number)]);
 const triples=rows=>rows.flatMap(([fc,spn,list])=>list.map(f=>[fc,spn,f].join(':'))).sort();
 a.equal(matrix.rows.length,126);a.equal(matrix.parts.length,6);a.equal(Object.keys(matrix.groups).length,37);
 a.equal(new Set(matrix.rows.map(x=>x[0])).size,126);a.equal(new Set(matrix.rows.map(x=>x[1])).size,126);
 a.deepEqual(triples(matrix.rows),triples(code));
 a.equal(new Set(triples(matrix.rows)).size,763);
 const ctx={family:'endurant-hd',edition:matrix.edition};
 let looked=0,bad=0;
 for(const [fc,spn,options,group,idx,page,part] of matrix.rows){
  a.ok([19,20,21,22].includes(idx)&&Number.isInteger(page)&&page>0);
  const exact=route(matrix,{...ctx,mode:'fc',code:'FC '+fc});
  a.equal(exact.state,'choose-fmi');
  a.deepEqual(exact.reference,{fc,spn,options,group,indexPage:idx,sectionPage:page,part});
  a.deepEqual(route(matrix,{...ctx,mode:'spn-fmi',spn:String(spn)}).reference,exact.reference);
  looked+=2;
  for(const fmi of options){
   const r=route(matrix,{...ctx,mode:'spn-fmi',spn:String(spn),fmi:String(fmi)});
   a.equal(r.state,'exact-reference');a.equal(r.fmi,fmi);a.deepEqual(r.reference,exact.reference);
   looked++;
  }
  for(let f=0;f<=31;f++)if(!options.includes(f)){
   a.equal(route(matrix,{...ctx,mode:'spn-fmi',spn:String(spn),fmi:String(f)}).state,'not-in-slice');bad++;
  }
 }
 for(const [group,fcs] of Object.entries(matrix.groups)){
  const r=route(matrix,{...ctx,mode:'group',group});
  a.equal(r.state,'group-index');a.deepEqual(r.references.map(x=>x.fc),fcs);
 }
 for(const p of matrix.parts){
  const selected=matrix.rows.filter(x=>x[6]===p.pr);
  a.equal(selected.length,p.rows);a.equal(selected[0][0],p.first);a.equal(selected.at(-1)[0],p.last);
  a.equal(selected.reduce((n,x)=>n+x[2].length,0),p.keys);
 }
 for(const code of ['101','211','376','618','781','992'])
  a.equal(route(matrix,{...ctx,mode:'fc',code}).state,'not-in-slice');
 a.equal(route(matrix,{...ctx,family:'endurant-xd',mode:'fc',code:'100'}).state,'choose-or-verify-family');
 a.equal(route(matrix,{...ctx,edition:'unknown',mode:'fc',code:'100'}).state,'verify-edition');
 a.equal(route(matrix,{...ctx,mode:'spn-fmi',spn:'168',fmi:'32'}).state,'invalid-code');
 a.equal(route(matrix,{...ctx,mode:'spn-fmi',spn:'524288',fmi:'0'}).state,'invalid-code');
 a.equal(route(matrix,{...ctx,mode:'fc',code:'FC100'}).state,'invalid-code');
 a.equal(route(matrix,{...ctx,mode:'group',group:'__proto__'}).state,'not-in-slice');
 return {looked,bad,groups:37,boundary:12};
}
console.log(JSON.stringify(validate(matrix,data.toString('utf8'),routeEndurant,assert)));
