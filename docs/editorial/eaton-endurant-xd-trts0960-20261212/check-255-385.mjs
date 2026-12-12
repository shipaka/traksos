import {readFileSync} from 'node:fs';
function validate(d,prior=[]){
 let n=0;const ck=(p,l)=>{if(!p)throw Error(l);n++};
 const rows=[...prior.flatMap(p=>p.chapters),...d.chapters], fc=new Map(),pair=new Map(),family=d.source.family;
 for(const c of rows){
  ck(!fc.has(c.fc)&&c.locator===`TS0960FC${c.fc}`,"FC/locator");fc.set(c.fc,c);
  ck(c.chapterSourceAddress===3&&/^\w+ 20\d\d - [A-Z]$/.test(c.chapterRev),"SA/revision");
  for(const f of c.fmi){const k=`${c.spn}:${f}`;ck(Number.isInteger(f)&&f>=0&&f<=31&&!pair.has(k),"pair collision "+k);pair.set(k,c);}
 }
 const route=(name,m,q)=>{
  if(name!==family||(q.sa!==undefined&&q.sa!==3))return null;
  if(m==="FC"){const c=fc.get(q.fc);return c&&(q.spn===undefined&&q.fmi===undefined||q.spn===c.spn&&c.fmi.includes(q.fmi))?c:null;}
  if(m!=="SPN_FMI"||q.sa!==3)return null;
  if(q.fmi===undefined){
   const supportedHere=[...pair.keys()].filter(k=>k.startsWith(`${q.spn}:`)).map(k=>+k.split(":")[1]);
   return supportedHere.length?{needsFmi:true,outsideScope:d.relatedOutsideScope.some(x=>x.spn===q.spn)}:null;
  }
  return pair.get(`${q.spn}:${q.fmi}`)??null;
 };
 for(const c of d.chapters){
  ck(route(family,"FC",{fc:c.fc})===c,"exact FC");
  ck(route(family,"FC",{fc:c.fc,spn:c.spn})===null,"incomplete FC crosscheck");
  ck(route(family,"SPN_FMI",{sa:3,spn:c.spn})?.needsFmi,"missing FMI");
  for(const f of c.fmi){
   const q={sa:3,spn:c.spn,fmi:f};
   ck(route(family,"SPN_FMI",q)===c,"exact J1939");ck(route(family,"FC",{...q,fc:c.fc})===c,"agrees");ck(route(family,"FC",{...q,fc:-1})===null,"conflict");
   for(const sa of [0,undefined])ck(route(family,"SPN_FMI",{...q,sa})===null,"wrong or unknown SA");
   for(const m of ["Autocom","Delphi"])ck(route(family,m,q)===null,"unverified vendor mapping");
   ck(route("Endurant HD","SPN_FMI",q)===null,"different transmission");
  }
 }
 const x=d.relatedOutsideScope[0];ck(x.fc===949&&x.spn===5052&&x.status==="locator-only","outside locator");
 ck(route(family,"SPN_FMI",{sa:3,spn:5052}).outsideScope,"SPN 5052 ambiguity");
 for(const fmi of x.fmi)ck(route(family,"SPN_FMI",{sa:3,spn:5052,fmi})===null,"never remap PTO to rpm");
 ck(route(family,"FC",{fc:949})===null,"exclude unrelated FC");
 ck(d.chapters.length===10&&d.chapters.reduce((n,c)=>n+c.fmi.length,0)===140,"scope totals");
 return {assertions:n,chapters:rows.length,pairs:pair.size};
}
const load=file=>JSON.parse(readFileSync(file,'utf8'));
const data=load(new URL('./index-255-385.json',import.meta.url));
console.log(validate(data,process.argv.slice(2).map(load)));
