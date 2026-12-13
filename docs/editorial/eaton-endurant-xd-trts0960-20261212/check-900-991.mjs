import {readFileSync} from 'node:fs';
function validate(doc,previous=[],indexFCs=[]){
 let n=0;const ck=(p,l)=>{if(!p)throw Error(l);n++};
 const rows=[...previous.flatMap(x=>x.chapters),...doc.chapters],fc=new Map(),pairs=new Map();
 for(const c of rows){
  ck(!fc.has(c.fc)&&c.locator===`TS0960FC${c.fc}`,"unique chapter");
  ck(c.chapterSourceAddress===3,"SA");fc.set(c.fc,c);
  for(const f of c.fmi){const k=`${c.spn}:${f}`;ck(Number.isInteger(f)&&f>=0&&f<=31&&!pairs.has(k),"unique pair "+k);pairs.set(k,c);}
 }
 const route=(scope,type,q)=>{
  if(scope!==doc.scope||(q.sa!==undefined&&q.sa!==3))return null;
  if(type==="FC")return fc.get(q.fc)??null;
  if(type==="SPN_FMI"&&q.sa===3&&Number.isInteger(q.fmi))return pairs.get(`${q.spn}:${q.fmi}`)??null;
  return null;
 };
 for(const c of doc.chapters){
  ck(c.fc>=900&&c.fc<=991&&c.group&&c.title,"editorial scope");
  ck(route(doc.scope,"FC",{fc:c.fc})===c,"exact FC route");
  ck(route("Endurant HD","FC",{fc:c.fc})===null,"wrong family");
  ck(route(doc.scope,"SPN_FMI",{spn:c.spn,sa:3})===null,"prompt FMI");
  for(const fmi of c.fmi){const q={spn:c.spn,fmi,sa:3};
   ck(route(doc.scope,"SPN_FMI",q)===c,"exact pair");
   for(const sa of [0,undefined])ck(route(doc.scope,"SPN_FMI",{...q,sa})===null,"wrong or absent SA");
   for(const t of ["Autocom","Delphi","raw-number"])ck(route(doc.scope,t,q)===null,"unverified crosswalk");
  }
 }
 for(const fmi of [7,14])ck(route(doc.scope,"SPN_FMI",{spn:5052,fmi,sa:3})?.fc===949,"PTO mapping");
 const has345=previous.some(x=>x.chapters.some(c=>c.fc===345));
 ck((route(doc.scope,"SPN_FMI",{spn:5052,fmi:0,sa:3})?.fc??null)===(has345?345:null),"engine and PTO stay separate");
 ck(route(doc.scope,"SPN_FMI",{spn:5052,fmi:1,sa:3})===null,"no fabricated interpretation");
 ck(doc.chapters.length===29&&doc.chapters.reduce((n,r)=>n+r.fmi.length,0)===169,"package counts");
 if(previous.length){
  ck(previous.length===5&&indexFCs.length===143&&rows.length===143,"all prior blocks supplied");
  for(const f of indexFCs)ck(fc.has(f),"index heading absent "+f);
  ck(pairs.size===878,"expected full exact pair count");
  for(const fmi of [14,20,21,31])ck(route(doc.scope,"SPN_FMI",{spn:37,fmi,sa:3})===null,"FC215 difference remains excluded");
 }
 return {checks:n,chapters:rows.length,pairs:pairs.size};
}
const load=p=>JSON.parse(readFileSync(p,'utf8'));
const indexFCs=[100,105,110,115,116,117,120,122,123,125,126,127,128,135,136,137,143,144,145,147,148,150,151,152,153,154,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,180,181,183,184,185,186,187,188,190,191,192,193,194,195,199,200,201,202,205,206,210,212,215,250,255,275,295,315,320,345,350,370,375,385,511,512,513,514,570,576,577,596,597,616,617,636,637,646,647,700,701,702,705,706,716,717,730,740,760,775,780,785,786,787,788,789,815,900,902,905,910,912,915,920,922,925,949,950,960,962,963,965,970,975,977,980,981,982,983,984,985,986,987,988,990,991];
console.log(validate(load(new URL('./index-900-991.json',import.meta.url)),process.argv.slice(2).map(load),indexFCs));
