import {readFileSync} from "node:fs";
function verify(idx,variants,cmp,archive,s){
 const ok=(x,m)=>{if(!x)throw Error(m)},rows=t=>t.trimEnd().split("\n").slice(1).map(l=>l.split("\t"));
 const L=new Map(),T=new Map();
 for(const [f,e,c,tp,p,pub] of rows(idx)){ok(f==="hydronic-s3-cl"&&e==="0E"&&!L.has(c)&&/^P000[0-9A-F]{3,4}$/.test(c)&&+p>=7&&+p<=11,"valid print locator");L.set(c,pub);if(tp!=="-"){ok(/^\d{3}$/.test(tp)&&pub==="confirmed-link","TP7 key");T.set(tp,(T.get(tp)??[]).concat(c));}}
 const amb={"010":["P000310","P000311"],"011":["P000312","P000313"],"044":["P000253","P000254","P000255"],"045":["P000256","P000257"],"090":["P000301","P000302"]};
 ok(L.size===56&&T.size===48&&[...T.values()].flat().length===54&&[...T.values()].filter(x=>x.length>1).length===5&&Object.entries(amb).every(([k,w])=>T.get(k).join(",")===w.join(",")),"alias coverage");
 ok(L.get("P0005000")==="manual-review-only"&&!L.has("P000500")&&L.get("P000A00")==="long-only","exact token");
 const V=rows(variants);ok(V.length===16&&new Set(V.map(x=>x[0])).size===16&&V.every(([n,m,v,f,k,p])=>/^\d\d\.\d{4}\.05\.0000$/.test(n)&&/^[BD][45]E$/.test(m)&&v==="12"&&p==="1"),"cover variants");
 const chunk=archive.split("private val table3=mapOf(")[1].split("\n    )")[0];
 const A=new Map([...chunk.matchAll(/"(\d{3})"\s+to\s+"([^"]+)"/g)].map(x=>[x[1],[...new Set(x[2].match(/P000[0-9A-F]{3}\b/g)??[])].sort()]));
 const checked=new Set(),different=[];
 for(const [k,cl,air,type] of rows(cmp)){
  const b=(A.get(k)??[]).join(",")||"-",a=(T.get(k)??[]).sort().join(",");
  ok(!checked.has(k)&&a===cl&&b===air&&type===(b==="-"?"not-in-archive":a===b?"same-codes-not-alias":"different"),"archive comparison");checked.add(k);if(type==="different")different.push(k);
 }
 ok(checked.size===48&&different.includes("060")&&different.includes("033")&&s.includes('data-mode="TP7"')&&s.includes('data-mode="EasyScan"'),"negative scope and diagram");
 return {locators:L.size,links:54,short:T.size,ambiguous:5,compared:checked.size,different,variants:V.length,hold:1};
}
const r=f=>readFileSync(new URL(f,import.meta.url),"utf8");console.log(verify(r("index.tsv"),r("variants.tsv"),r("tp7-comparison.tsv"),r("../../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/HeaterReference.kt"),r("lookup.svg")));
