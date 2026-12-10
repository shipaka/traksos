// Read-only historical research inventory. Not a DTC decoder or a fitment catalogue.
import {createHash} from 'node:crypto';
type Row=Readonly<Record<string,unknown>>;
export const HINO_RESEARCH_FILES=Object.freeze(Array.from({length:11},(_,i)=>'mini-diagnostic/docs/research-data/hino-truck-r'+(i+1)+'-20261207.json'));
type EntryKind='description'|'pointer'|'held';
export type HinoResearchEntry={
 id:string;packageFile:string;round:number;rowIndex:number;sourceKey:string;sourceUrl:string;sourceContext:string|null;
 locator:string;code:string;subcode:string|null;scope:string|null;ecu:string|null;kind:EntryKind;description:string|null;
 observation:Row;sourceMetadata:Row;audience:'internal-editorial';publicationReady:false;fitmentVerified:false;
};
function object(v:unknown):Row{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid Hino research object');return v as Row;}
function str(v:unknown,label:string):string{if(typeof v!=='string'||!v.trim()||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid Hino research '+label);return v;}
function optional(v:unknown,label:string):string|null{return v===undefined||v===null?null:str(v,label);}
function url(v:unknown):string{const s=str(v,'source URL'),u=new URL(s);if(u.protocol!=='https:'||u.username||u.password)throw Error('Invalid Hino research URL');return s;}
const norm=(s:string)=>s.trim().toUpperCase();
export function buildHinoResearchIndex(files:ReadonlyMap<string,string>):HinoResearchEntry[]{
 const out:HinoResearchEntry[]=[];
 for(const [i,file] of HINO_RESEARCH_FILES.entries()){
  const raw=files.get(file);if(raw===undefined)throw Error('Missing Hino research file: '+file);
  const d=object(JSON.parse(raw)),round=i+1;
  if(d.schema!=='traksos-research-hino-r'+round||d.status!=='research_only_not_importable')throw Error('Unexpected Hino research schema/status');
  const sources=object(d.sources),rows=d.records;if(!Array.isArray(rows))throw Error('Missing Hino research records');
  const keys=new Set<string>();
  for(const [rowIndex,value] of rows.entries()){
   const row=object(value);if(row.publish!==false)throw Error('Unexpected Hino research publication flag');
   const sourceKey=str(row.source,'source key');
   if(!Object.prototype.hasOwnProperty.call(sources,sourceKey))throw Error('Unknown Hino research source key');
   const sourceMetadata=object(sources[sourceKey]),sourceUrl=url(sourceMetadata.url);
   const code=str(row.code,'literal code'),subcode=optional(row.subcode,'subcode'),scope=optional(row.scope,'scope'),ecu=optional(row.ecu,'ECU');
   const locator=str(row.locator,'locator'),description=optional(row.description,'description'),evidence=optional(row.evidence,'evidence');
   const kind:EntryKind=evidence?.includes('hold')?'held':description===null?'pointer':'description';
   // Rounds are independent namespaces; no automatic equivalence between refinements,
   // source mirrors, manufacturer codes, grouped numeric indications or monitor aliases.
   const identity=JSON.stringify([file,sourceKey,scope,ecu,code,subcode]);
   if(keys.has(identity))throw Error('Duplicate Hino research source identity: '+identity);keys.add(identity);
   out.push({id:createHash('sha256').update(identity).digest('hex'),packageFile:file,round,rowIndex,sourceKey,sourceUrl,sourceContext:optional(sourceMetadata.scope,'source context'),locator,code,subcode,scope,ecu,kind,description,observation:row,sourceMetadata,audience:'internal-editorial',publicationReady:false,fitmentVerified:false});
  }
 }
 return out;
}
export function findHinoResearchEntries(index:readonly HinoResearchEntry[],q:{code:string;round?:number;sourceKey?:string;scope?:string;subcode?:string;includeHeld?:boolean}){
 const code=norm(str(q.code,'query code')),scope=q.scope===undefined?null:norm(str(q.scope,'query scope')),subcode=q.subcode===undefined?null:norm(str(q.subcode,'query subcode'));
 if(q.round!==undefined&&(!Number.isInteger(q.round)||q.round<1||q.round>11))throw Error('Invalid Hino research round');
 if(q.sourceKey!==undefined&&q.round===undefined)throw Error('Source key requires research round');
 return index.filter(r=>norm(r.code)===code&&(q.includeHeld||r.kind!=='held')&&(q.round===undefined||r.round===q.round)&&(q.sourceKey===undefined||r.sourceKey===q.sourceKey)&&(scope===null||(r.scope!==null&&norm(r.scope)===scope))&&(subcode===null||(r.subcode!==null&&norm(r.subcode)===subcode)));
}
export function summarizeHinoResearchIndex(index:readonly HinoResearchEntry[]){
 const byRound=HINO_RESEARCH_FILES.map((_,i)=>({round:i+1,rows:0,description:0,pointer:0,held:0}));
 for(const r of index){const c=byRound[r.round-1];c.rows++;c[r.kind]++;}
 return {rows:index.length,withDescription:index.filter(r=>r.description!==null).length,withoutDescription:index.filter(r=>r.description===null).length,held:index.filter(r=>r.kind==='held').length,byRound,audience:'internal-editorial' as const,publicationReady:false as const,fitmentVerified:false as const};
}
