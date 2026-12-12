import {readFileSync} from 'node:fs';
function validate(d,p=[]){
 let n=0;const ck=(yes,l)=>{if(!yes)throw Error(l);++n;};
 const rows=[...p.flatMap(x=>x.chapters),...d.chapters],fc=new Map(),pair=new Map();
 for(const c of rows){
  ck(!fc.has(c.fc)&&c.locator===`TS0960FC${c.fc}`,"FC uniqueness and locator");
  ck(c.chapterSourceAddress===3,"SA scope");fc.set(c.fc,c);
  for(const f of c.fmi){const k=`${c.spn}:${f}`;ck(Number.isInteger(f)&&f>=0&&f<=31&&!pair.has(k),"pair uniqueness "+k);pair.set(k,c);}
 }
 const route=(scope,mode,q)=>{
  if(scope!==d.scope||(q.sa!==undefined&&q.sa!==3))return null;
  if(mode==="fc"){
   const c=fc.get(q.fc);
   return c&&(q.spn===undefined&&q.fmi===undefined||q.spn===c.spn&&c.fmi.includes(q.fmi))?c:null;
  }
  if(mode==="spn-fmi"&&q.sa===3&&Number.isInteger(q.fmi))return pair.get(`${q.spn}:${q.fmi}`)??null;
  return null;
 };
 for(const c of d.chapters){
  ck(c.fc>=636&&c.fc<=815&&c.group&&c.title,"chapter scope");
  ck(route(d.scope,"fc",{fc:c.fc})===c,"exact FC");
  ck(route("Endurant HD","fc",{fc:c.fc})===null,"transmission family");
  ck(route(d.scope,"spn-fmi",{spn:c.spn,sa:3})===null,"missing FMI");
  for(const fmi of c.fmi){
   const q={spn:c.spn,sa:3,fmi};
   ck(route(d.scope,"spn-fmi",q)===c,"exact SPN/FMI");
   ck(route(d.scope,"fc",{...q,fc:c.fc})===c,"consistent formats");
   ck(route(d.scope,"fc",{...q,fc:c.fc,spn:-1})===null,"contradictory formats");
   for(const sa of [undefined,0])ck(route(d.scope,"spn-fmi",{...q,sa})===null,"missing or wrong SA");
   for(const mode of ["raw-number","Autocom","Delphi"])ck(route(d.scope,mode,q)===null,"unsupported crosswalk");
  }
 }
 ck(fc.get(716).chapterRev==="September 2026 - C"&&fc.get(717).chapterRev==="November 2026 - B","chapter revisions retained");
 ck(route(d.scope,"fc",{fc:787})?.spn===5953,"FC787 locates rail C");
 ck(route(d.scope,"spn-fmi",{spn:5953,fmi:7,sa:3})?.fc===787,"rail C reverse lookup");
 ck(route(d.scope,"fc",{fc:787,spn:787,sa:3,fmi:7})===null,"reject FC/SPN mix");
 const priorIncludes570=p.some(x=>x.chapters.some(c=>c.fc===570));
 ck((route(d.scope,"spn-fmi",{spn:787,sa:3,fmi:7})?.fc??null)===(priorIncludes570?570:null),"SPN787 remains separate");
 ck(d.chapters.length===22,"number of OEM chapters");
 return {assertions:n,chapters:rows.length,pairs:pair.size};
}
const load=p=>JSON.parse(readFileSync(p,'utf8'));
console.log(validate(load(new URL('./index-636-815.json',import.meta.url)),process.argv.slice(2).map(load)));
