import {readFileSync} from 'node:fs';
function validate(d,p=[]){
 let n=0;const ck=(pass,l)=>{if(!pass)throw Error(l);n++};
 const rows=[...p.flatMap(x=>x.chapters),...d.chapters],fc=new Map(),pair=new Map();
 for(const c of rows){
  ck(!fc.has(c.fc)&&c.locator===`TS0960FC${c.fc}`,"unique FC and locator");
  ck(c.chapterSourceAddress===3,"SA 3");fc.set(c.fc,c);
  for(const f of c.fmi){const k=`${c.spn}:${f}`;ck(!pair.has(k)&&Number.isInteger(f)&&f>=0&&f<=31,"unique pair "+k);pair.set(k,c);}
 }
 const route=(scope,f,q)=>{
   if(scope!==d.scope||(q.sa!==undefined&&q.sa!==3))return null;
   if(f==="fc"){
    const c=fc.get(q.fc);
    return c&&(q.spn===undefined&&q.fmi===undefined||q.spn===c.spn&&c.fmi.includes(q.fmi))?c:null;
   }
   if(f==="spn-fmi"&&q.sa===3&&Number.isInteger(q.fmi))return pair.get(`${q.spn}:${q.fmi}`)??null;
   return null;
 };
 for(const c of d.chapters){
  ck(route(d.scope,"fc",{fc:c.fc})===c,"exact FC");
  ck(route("Endurant HD","fc",{fc:c.fc})===null,"family");
  ck(route(d.scope,"spn-fmi",{sa:3,spn:c.spn})===null,"FMI required");
  ck(c.chapterRev===d.source.indexRevision&&c.fc>=511&&c.fc<=617,"range and edition");
  for(const fmi of c.fmi){const q={sa:3,spn:c.spn,fmi};ck(route(d.scope,"spn-fmi",q)===c,"exact pair");ck(route(d.scope,"fc",{...q,fc:c.fc})===c,"agreeing FC and pair");ck(route(d.scope,"fc",{...q,spn:-1,fc:c.fc})===null,"conflicting values");for(const sa of [0,undefined])ck(route(d.scope,"spn-fmi",{...q,sa})===null,"wrong or unknown SA");for(const f of ["Autocom","Delphi","printed-label"])ck(route(d.scope,f,{...q,label:c.printedLabel})===null,"no inferred crosswalk");}
 }
 const a5=d.chapters.filter(c=>c.printedLabel==="A5");
 ck(JSON.stringify(a5.map(({fc,spn})=>({fc,spn})))===JSON.stringify(d.labelsHeldForPhysicalReview[0].references),"A5 review scope");
 ck(a5.length===2&&route(d.scope,"printed-label",{label:"A5"})===null,"A5 not unique");
 ck(route(d.scope,"spn-fmi",{spn:787,fmi:31,sa:3})===null,"no borrowed FMI");
 ck(route(d.scope,"spn-fmi",{spn:5901,fmi:31,sa:3})?.fc===596,"exact A5 variant");
 ck(d.chapters.length===11&&d.chapters.reduce((n,c)=>n+c.fmi.length,0)===141,"counts");
 return {assertions:n,chapters:rows.length,pairs:pair.size};
}
const load=p=>JSON.parse(readFileSync(p,'utf8'));
console.log(validate(load(new URL('./index-511-617.json',import.meta.url)),process.argv.slice(2).map(load)));
