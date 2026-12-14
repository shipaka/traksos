// Reports the real editorial queue; does not open a database or write/publish data.
import {readFile,readdir} from 'node:fs/promises';
import {auditEditorialCatalog} from '../domain/sharedDtcEditorialAudit.ts';
import {techBaseDtcLinkCandidates} from '../domain/techbase.ts';
const packetDir=new URL('../../data/dtc-editorial/',import.meta.url);
const candidateDir=new URL('../../data/dtc-candidates/',import.meta.url);
const internalName=/^[a-z0-9-]+\.json$/;
async function main(){
 const files=(await readdir(packetDir,{withFileTypes:true})).filter(d=>d.isFile()&&internalName.test(d.name)).map(d=>d.name).sort();
 const packets=new Map<string,unknown>(), packages=new Map<string,string>(), names=new Set<string>();
 for(const file of files){
  try{
   const doc:unknown=JSON.parse(await readFile(new URL(file,packetDir),'utf8'));
   packets.set(file,doc);
   if(doc&&typeof doc==='object'&&'cards' in doc&&Array.isArray(doc.cards))
    for(const row of doc.cards)if(typeof row?.package==='string'&&internalName.test(row.package))names.add(row.package);
  }catch{packets.set(file,null);}
 }
 for(const file of names){
  try{packages.set(file,await readFile(new URL(file,candidateDir),'utf8'));}catch{/* Reported by the exact source gate. */}
 }
 const refs=techBaseDtcLinkCandidates(['master'],'master').flatMap(({doc,version,bindings})=>
  bindings.map(b=>({...b,id:doc.id,version})));
 const report=auditEditorialCatalog(packets,packages,refs);
 console.log(JSON.stringify(report,null,2));
 if(report.invalidPackets.length)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
