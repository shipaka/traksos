import {readFileSync} from "node:fs";
function verify(tsv,graphic){
 const ok=(x,m)=>{if(!x)throw new Error(m);};
 const [header,...lines]=tsv.trimEnd().split("\n");
 ok(header==="node\tzone\ttitle_ru\tapproximate_location_ru\tusa183485344_print\tusa184039858_print\tusa192181780_print\tscope","header");
 const keys=new Set(),zones=new Set(),byNode=new Map(),pages=[new Set(),new Set(),new Set()];let measured=0,locator=0,missing=0;
 for(const line of lines){
  const [id,zone,title,where,...tail]=line.split("\t");ok(tail.length===4&&!keys.has(id)&&title&&where,"row");
  keys.add(id);zones.add(zone);ok(graphic.includes('data-node="'+id+'"'),"map row");
  const scope=tail[3];ok(["zone","locator"].includes(scope),"scope");if(scope==="zone")measured++;else locator++;
  const p=tail.slice(0,3);ok(p[2]!=="-","latest locator");
  p.forEach((x,i)=>{if(x==="-"){missing++;return;}ok(/^[1-9]\d*$/.test(x)&&+x<=[112,124,134][i]&&!pages[i].has(x),"edition page");pages[i].add(x);});
  byNode.set(id,p);
 }
 ok(keys.size===12&&zones.size===4&&zones.has("index-only")&&measured===10&&locator===2&&missing===6,"coverage counts");
 for(const [key,wanted] of Object.entries({FRC:"-,69,73",EFRC:"-,73,79","FUSE-HOLDER-12V":"-,76,77","CHASSIS-FUSEBOX":"-,78,82",BBEC:"68,81,85",FCIOM:"-,-,93",TBIOM:"76,89,97",CCIOM:"80,93,101",RCIOM:"85,98,106",VMCU:"90,103,112",ELCP:"100,113,122",DIAGNOSTIC:"43,44,48"}))ok(byNode.get(key)?.join(",")===wanted,"locator "+key);
 return {nodes:keys.size,physicalZones:zones.size-1,locations:measured,locatorOnly:locator,pages:pages.reduce((x,s)=>x+s.size,0),unlisted:missing};
}
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8");
console.log(verify(read("index.tsv"),read("zones.svg")));