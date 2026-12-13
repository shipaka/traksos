// Offline structural inventory only. Does not stage, verify rights or publish.
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareEditorialPacket } from '../domain/sharedDtcEditorial.ts';

const packetRoot=new URL('../../data/dtc-editorial/',import.meta.url);
const sourceRoot=new URL('../../data/dtc-candidates/',import.meta.url);
const packetName=/^[a-z0-9-]+\.json$/;
const fields=['location','measurements','wiring','illustrations'] as const;
type Counts=Record<typeof fields[number],number>;
const zero=():Counts=>({location:0,measurements:0,wiring:0,illustrations:0});
type Prepared=ReturnType<typeof prepareEditorialPacket>[number];
type Bucket={make:string;protocol:string;ecu:string;variant:string;records:number;sectionsNotBilingual:Counts};
type Existing={packet:string;candidateId:string};

export async function collectEditorialCoverage(){
  const files=(await readdir(packetRoot,{withFileTypes:true}))
    .filter(x=>x.isFile()&&packetName.test(x.name)).map(x=>x.name).sort();
  const packages=new Map<string,string>();
  const seen=new Map<string,{entry:Existing;row:Prepared}>();
  const ambiguous=new Set<string>();
  const groups=new Map<string,Bucket>();
  const collisions:{canonicalId:string;first:Existing;again:Existing}[]=[];
  const blocked:{packet:string;reason:string}[]=[];
  const checked:{packet:string;matched:number}[]=[];
  const missing=zero();
  let matchedOccurrences=0;
  for(const name of files){
    let prepared:Prepared[];
    try{
      const raw=JSON.parse(await readFile(new URL(name,packetRoot),'utf8'));
      if(!Array.isArray(raw?.cards)||raw.cards.length<1||raw.cards.length>500)throw Error('Invalid editorial packet size');
      for(const row of raw.cards){
        const source=row?.package;
        if(typeof source!=='string'||!packetName.test(source))throw Error('Invalid source package name');
        if(!packages.has(source))packages.set(source,await readFile(new URL(source,sourceRoot),'utf8'));
      }
      prepared=prepareEditorialPacket(raw,packages);
    }catch(error){
      blocked.push({packet:name,reason:error instanceof Error?error.message:String(error)});
      continue;
    }
    checked.push({packet:name,matched:prepared.length});matchedOccurrences+=prepared.length;
    for(const row of prepared){
      const id=row.canonicalId,again={packet:name,candidateId:row.candidateId};
      const first=seen.get(id);
      if(first){ambiguous.add(id);collisions.push({canonicalId:id,first:first.entry,again});continue;}
      seen.set(id,{entry:again,row});
    }
  }
  for(const [id,{row}] of seen){
      // A repeated identity needs editorial reconciliation; do not arbitrarily
      // choose the first packet's field coverage.
      if(ambiguous.has(id))continue;
      const [protocol,make,scopedEcu]=JSON.parse(id) as [string,string,string,string];
      const [ecu,variant]=JSON.parse(scopedEcu) as [string,string];
      const key=JSON.stringify([make,protocol,ecu,variant]);
      const group=groups.get(key)??{make,protocol,ecu,variant,records:0,sectionsNotBilingual:zero()};
      group.records++;
      for(const field of fields){
        const {ru,en}=row.reviewDraft.editorial;
        // A section counts as complete only when both language fields exist.
        if(!ru[field]||!en[field]){missing[field]++;group.sectionsNotBilingual[field]++;}
      }
      groups.set(key,group);
  }
  const illustrationEntries=await readdir(new URL('illustrations/',packetRoot),{withFileTypes:true});
  const localIllustrationFiles=illustrationEntries.filter(x=>x.isFile()&&/\.(svg|png|jpe?g|webp)$/i.test(x.name)).length;
  return {status:'offline-structural-audit',publicationReady:0,rightsAssessment:'not-run',vehicleFitmentAssessment:'not-run',
    packets:files.length,matchedOccurrences,uniqueCanonicalRecords:seen.size,unambiguousCanonicalRecords:seen.size-ambiguous.size,
    localIllustrationFiles,checked,blocked,collisions,
    sectionsNotBilingual:missing,
    groups:[...groups.values()].sort((a,b)=>JSON.stringify([a.make,a.protocol,a.ecu,a.variant]).localeCompare(JSON.stringify([b.make,b.protocol,b.ecu,b.variant]),'en'))};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  collectEditorialCoverage().then(report=>console.log(JSON.stringify(report,null,2)))
    .catch(error=>{console.error(error);process.exitCode=1;});
}
