import {readFileSync} from "node:fs";
function verify(tsv,loc,svg){
 const fail=(v,msg)=>{if(!v)throw Error(msg)};
 const [header,...lines]=tsv.trim().split("\n");fail(lines.length===29&&header.startsWith("position\tclassification"),"29 positions");
 const map=new Map(), counts={};lines.forEach((line,i)=>{const [n,s,old,current,opt]=line.split("\t");
  fail(+n===i+1&&old==="22"&&current==="24"&&opt===([8,9,10,11].includes(+n)?"yes":"no"),"position/page/option");
  map.set(+n,s);counts[s]=(counts[s]??0)+1;});
 const expected={"changed-value":[9,10],"removed-label":[12,13,14,17],"new-label":[21,22],"unassigned-both":[28],"same-row-check-option":[8,11]};
 for(const [s,ns] of Object.entries(expected))fail(counts[s]===ns.length&&ns.every(n=>map.get(n)===s),"classification "+s);
 fail(counts["same-row"]===18,"remaining");
 fail(loc.trim().split("\n").length===8&&loc.includes("aux-three\t21\t23,25")&&loc.includes("trailer-j560\t23\t26"),"separate interfaces");
 fail(svg.includes("viewBox=\"0 0 288 312\"")&&svg.includes("не распиновка"),"original navigation");
 return {positions:29,wideDifferences:8,qualifiedSame:2,unchanged:18,unassigned:1,locators:7};
}
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
console.log(verify(read("positions.tsv"),read("locators.tsv"),read("editions.svg")));
