import {readFileSync} from "node:fs";
function verify(index,variants,archive,svg){
 const req=(cond,m)=>{if(!cond)throw Error(m);};const rows=x=>x.trimEnd().split("\n").slice(1).map(l=>l.split("\t"));
 const a=new Set([...archive.matchAll(/"(P000[0-9A-F]{3})"\s+to\s+"/g)].map(x=>x[1]));req(a.size===59,"Airtronic slice");
 const keys=new Map(),groups=new Set(),seenCaps=new Set();let rel=0,absent=0,adr=0,moved=0;
 for(const [family,code,g,pC,pD,observed,note,...rest] of rows(index)){
  req(!rest.length&&family==="hydronic-s3"&&/^P000[0-9A-F]{3}$/.test(code)&&!keys.has(code),"identity");
  req(+pC>=8&&+pC<=12&&+pD>=8&&+pD<=13,"printed locator");if(pC!==pD)moved++;
  req(svg.includes('data-group="'+g+'"'),"map group");
  if(a.has(code)){req(observed==="same-token-not-alias","must not be alias");rel++;}else{req(observed==="not-in-airtronic-slice","negative");absent++;}
  req(note===(["P000258","P000259","P000394"].includes(code)?"confirm-ADR":"confirm-label"),"variant");
  if(note==="confirm-ADR")adr++;groups.add(g);keys.set(code,[+pC,+pD,g]);seenCaps.add(code.toLowerCase());
 }
 req(keys.size===74&&seenCaps.size===74&&groups.size===6&&rel===55&&absent===19&&adr===3,"scope and counts");
 for(const k of ["P000130","P000131","P000132","P0002A2","P000113"])req(!keys.has(k),"no broad prefix aliases");
 for(const [k,pC,pD,g] of [["P000100",8,8,"coolant"],["P000110",8,8,"coolant"],["P000258",11,11,"pumps"],["P000316",12,13,"coolant"],["P0002A1",10,10,"pumps"]])req(JSON.stringify(keys.get(k))===JSON.stringify([pC,pD,g]),"known separator "+k);
 const pn=new Set(),cv=new Set(),dv=new Set();
 for(const [n,m,v,f,profile,src,...rest] of rows(variants)){
   req(!rest.length&&/^\d\d\.\d{4}\.05\.0000$/.test(n)&&!pn.has(n)&&["12","24"].includes(v)&&["diesel","petrol"].includes(f)&&["CS","CS-ADR","CS-VDP","CI-Bus"].includes(profile)&&["0C","0D","both"].includes(src),"label");
   req(v===(["D5L","D6L"].includes(m)?"24":"12")&&(profile!=="CS-ADR"||(m==="D6L"&&src==="0D")),"variant/voltage");
   if(src!=="0D")cv.add(n);if(src!=="0C")dv.add(n);pn.add(n);
 }
 req(pn.size===20&&cv.size===10&&dv.size===18&&[...cv].filter(x=>dv.has(x)).length===8,"variant coverage");
 return {codes:keys.size,locators:keys.size*2,groups:groups.size,rel,absent,adr,moved,variants:pn.size};
}
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8");
console.log(verify(read("index.tsv"),read("variants.tsv"),read("../../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/HeaterReference.kt"),read("lookup.svg")));
