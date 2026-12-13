// Offline review manifest. No DB, rendering, publication, or fitment inference.
import { createHash } from 'node:crypto';
import { readFile,readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareEditorialPacket } from '../domain/sharedDtcEditorial.ts';

const packetRoot=new URL('../../data/dtc-editorial/',import.meta.url);
const candidateRoot=new URL('../../data/dtc-candidates/',import.meta.url);
const packetName=/^volvo-[a-z0-9-]+-cards\.json$/;
const sourceName=/^[a-z0-9-]+\.json$/;

export function parseVolvoIllustrationReference(value:string|null){
  // A relative file and locally supplied editorial caption; not a URL.
  const parts=value?.trim().match(/^illustrations\/(volvo-[a-z0-9-]+\.svg)\s+—\s+(\S.*)$/u);
  return parts?{name:parts[1],caption:parts[2]}:null;
}
type Key={code:string;candidateId:string;locator:string};
type Group={make:'VOLVO';protocol:string;ecu:string;variant:string;asset:string;packet:string;keys:Key[]};
export async function collectVolvoIllustrationLinks(){
  const files=(await readdir(packetRoot,{withFileTypes:true}))
    .filter(x=>x.isFile()&&packetName.test(x.name)).map(x=>x.name).sort();
  const packages=new Map<string,string>();
  const identities=new Set<string>();
  const assets=new Map<string,{path:string;sha256:string;kind:'editorial-reference';rights:'manual-review-required'}>();
  const groups=new Map<string,Group>();
  for(const name of files){
    const raw=JSON.parse(await readFile(new URL(name,packetRoot),'utf8'));
    if(!Array.isArray(raw?.cards)||raw.cards.length<1||raw.cards.length>500)throw Error('Invalid packet '+name);
    for(const row of raw.cards){
      const source=row?.package;
      if(typeof source!=='string'||!sourceName.test(source))throw Error('Invalid source package '+name);
      if(!packages.has(source))packages.set(source,await readFile(new URL(source,candidateRoot),'utf8'));
    }
    for(const row of prepareEditorialPacket(raw,packages)){
      const [protocol,make,scopedEcu,code]=JSON.parse(row.canonicalId) as [string,string,string,string];
      const [ecu,variant]=JSON.parse(scopedEcu) as [string,string];
      if(make!=='VOLVO'||identities.has(row.canonicalId))throw Error('Unexpected or duplicate canonical key in '+name);
      identities.add(row.canonicalId);
      const {ru,en}=row.reviewDraft.editorial;
      const ruRef=parseVolvoIllustrationReference(ru.illustrations);
      const enRef=parseVolvoIllustrationReference(en.illustrations);
      if(!ruRef||!enRef||ruRef.name!==enRef.name)throw Error('Missing or divergent bilingual asset link in '+name+' '+code);
      if(!assets.has(ruRef.name)){
        const path='illustrations/'+ruRef.name;
        const bytes=await readFile(new URL(path,packetRoot));
        if(!/<svg\b/i.test(bytes.toString('utf8',0,512)))throw Error('Expected local SVG: '+path);
        assets.set(ruRef.name,{path,sha256:createHash('sha256').update(bytes).digest('hex'),
          kind:'editorial-reference',rights:'manual-review-required'});
      }
      const key=JSON.stringify([protocol,ecu,variant,ruRef.name,name]);
      const group=groups.get(key)??{make:'VOLVO',protocol,ecu,variant,asset:ruRef.name,packet:name,keys:[]};
      group.keys.push({code,candidateId:row.candidateId,locator:row.sourceLocator});
      groups.set(key,group);
    }
  }
  if(!files.length||!identities.size)throw Error('No Volvo editorial matches');
  return {schema:1,scope:'editorial-only',publicationReady:false,vehicleFitment:'not-established',rights:'manual-review-required',
    records:identities.size,packets:files.length,assets:Object.fromEntries([...assets].sort(([a],[b])=>a.localeCompare(b,'en'))),
    groups:[...groups.values()]};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  collectVolvoIllustrationLinks().then(r=>console.log(JSON.stringify(r,null,2)))
    .catch(e=>{console.error(e);process.exitCode=1;});
}
