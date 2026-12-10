// Internal editorial evidence browser. Never import these observations as DTCs or service limits.
import { createHash } from 'node:crypto';

type Row = Readonly<Record<string, unknown>>;
type Section = 'records' | 'measurement_observations' | 'monitor_observations' | 'monitor_context_observations' | 'field_observations';
type Category = 'measurement' | 'monitor-trigger' | 'monitor-context' | 'field-context' | 'bulletin-context';
type Spec = {file:string; section:Section; category:Category; target?:string};
const historical='hino-n04c-e13c-20261207.json';
const specs:readonly Spec[]=[
 {file:'hino-n04c-e13c-measurements-20261207.json',section:'records',category:'measurement',target:historical},
 {file:'hino-a09c-2008-20261207.json',section:'measurement_observations',category:'measurement',target:'hino-a09c-2008-20261207.json'},
 {file:'hino-abs-transmission-20261207.json',section:'measurement_observations',category:'measurement',target:'hino-abs-transmission-20261207.json'},
 {file:'hino-j08e-denso-gap-20261207.json',section:'measurement_observations',category:'measurement',target:'hino-j08e-denso-gap-20261207.json'},
 {file:'hino-dcu-oem-corrections-20261207.json',section:'measurement_observations',category:'measurement',target:'hino-dcu-oem-corrections-20261207.json'},
 {file:'hino-modern-oem-corrections-20261207.json',section:'measurement_observations',category:'measurement',target:'hino-modern-oem-corrections-20261207.json'},
 ...(['hino-dcu-oem-corrections-20261207.json','hino-modern-oem-corrections-20261207.json'] as const).map(file=>({file,section:'monitor_observations' as const,category:'monitor-trigger' as const,target:file})),
 {file:'hino-oem-monitor-scr-20261207.json',section:'monitor_observations',category:'monitor-trigger'},
 {file:'hino-oem-monitor-scr-20261207.json',section:'monitor_context_observations',category:'monitor-context'},
 ...(['hino-dcu-oem-corrections-20261207.json','hino-modern-oem-corrections-20261207.json','hino-vcs-hybrid-dcu-20261207.json'] as const).map(file=>({file,section:'field_observations' as const,category:'field-context' as const,target:file})),
 {file:'hino-oem-monitor-scr-20261207.json',section:'field_observations',category:'field-context'},
 {file:'hino-tsb-r4-20261207.json',section:'records',category:'bulletin-context'}
];
export const HINO_WORKSHOP_REFERENCE_FILES=Object.freeze([...new Set(specs.flatMap(s=>s.target?[s.file,s.target]:[s.file]))]);
const evidenceKinds=new Set(['candidate','candidate_visual_source','candidate_html_transcription','hold_source_conflict']);
const norm=(value:string)=>value.trim().toUpperCase();
const oemCode=(value:string)=>/^[PCBU][0-9A-F]{4}$/.test(value);
function object(v:unknown):Row{
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid Hino evidence object');
 return v as Row;
}
function str(v:unknown,label:string):string{
 if(typeof v!=='string'||!v.trim()||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid Hino evidence '+label);
 return v.trim();
}
function optional(v:unknown,label:string):string|null{
 return v===undefined||v===null?null:str(v,label);
}
function source(v:unknown):string{
 const s=str(v,'source'),u=new URL(s);
 if(u.protocol!=='https:'||u.username||u.password)throw Error('Invalid Hino evidence URL');
 return s;
}
function codes(row:Row):string[]{
 const values=row.linked_codes===undefined?(row.code===undefined?[]:[row.code]):row.linked_codes;
 if(!Array.isArray(values))throw Error('Invalid linked_codes');
 const list=values.map(v=>norm(str(v,'code')));
 if(list.some(v=>!oemCode(v))||new Set(list).size!==list.length)throw Error('Invalid or duplicate literal OEM code');
 if(row.code!==undefined&&!list.includes(norm(str(row.code,'code'))))throw Error('Conflicting code metadata');
 return list;
}
function rows(doc:Row,section:Section):Row[]{
 const v=doc[section];
 if(!Array.isArray(v))throw Error('Missing Hino evidence section: '+section);
 return v.map(object);
}
export type HinoCandidateIdentity={sourcePackage:string;protocol:'OEM';make:'HINO';ecu:string;variant:string;code:string};
export type HinoEvidenceLink={code:string;status:'exact-source-row'|'unique-source-row-ecu-unspecified'|'unresolved'|'ambiguous'|'held';candidate:HinoCandidateIdentity|null};
export type HinoWorkshopReference={
 id:string;sourcePackage:string;section:Section;rowIndex:number;category:Category;
 ecu:string|null;variant:string;codes:readonly string[];sourceUrl:string;sourceLocator:string;
 sourceEvidence:string;reviewStatus:'candidate'|'held';links:readonly HinoEvidenceLink[];
 audience:'internal-editorial';publicationReady:false;serviceLimit:false;observation:Row;
};
// Deliberately never join by code alone, never infer an ECU from similarly named variants,
// never turn bulletin or monitor rows into DTC candidates.
export function buildHinoWorkshopReferences(files:ReadonlyMap<string,string>):HinoWorkshopReference[]{
 const docs=new Map<string,Row>();
 for(const file of HINO_WORKSHOP_REFERENCE_FILES){
  const raw=files.get(file);if(raw===undefined)throw Error('Missing Hino evidence file: '+file);
  const doc=object(JSON.parse(raw));if(doc.schema!==1)throw Error('Unsupported Hino evidence schema: '+file);
  docs.set(file,doc);
 }
 const index:HinoWorkshopReference[]=[],ids=new Set<string>();
 for(const spec of specs){
  const candidates=spec.target?rows(docs.get(spec.target)!,'records').map(r=>{
   if(norm(str(r.protocol,'protocol'))!=='OEM'||norm(str(r.make,'make'))!=='HINO')throw Error('Unexpected Hino candidate identity');
   const code=norm(str(r.code,'code'));if(!oemCode(code))throw Error('Invalid candidate code');
   const ecu=norm(str(r.ecu,'ecu')),variant=norm(str(r.variant,'variant'));
   return {identity:{sourcePackage:spec.target!,protocol:'OEM' as const,make:'HINO' as const,ecu,variant,code},sourceUrl:source(r.source)};
  }):[];
  for(const [rowIndex,row] of rows(docs.get(spec.file)!,spec.section).entries()){
   const variant=norm(str(row.variant,'variant')),rawEcu=optional(row.ecu,'ecu'),ecu=rawEcu===null?null:norm(rawEcu);
   const sourceUrl=source(row.source),sourceLocator=str(row.locator,'locator'),list=codes(row);
   const sourceEvidence=str(row.source_evidence??row.evidence,'evidence');
   if(!evidenceKinds.has(sourceEvidence))throw Error('Unexpected Hino evidence flag');
   const originalStatus=optional(row.review_status,'review_status');
   if(originalStatus!==null&&originalStatus!=='candidate'&&!originalStatus.startsWith('hold'))throw Error('Unexpected Hino review status');
   const held=sourceEvidence.startsWith('hold')||originalStatus?.startsWith('hold')===true;
   if(spec.category==='monitor-trigger'&&row.kind!=='monitor_trigger_not_service_limit')throw Error('Unexpected monitor classification');
   if(spec.category==='monitor-context'&&row.kind!=='monitor_context')throw Error('Unexpected monitor context');
   const links:HinoEvidenceLink[]=list.map(code=>{
    if(held)return {code,status:'held',candidate:null};
    const matches=candidates.filter(r=>r.identity.code===code&&r.identity.variant===variant&&r.sourceUrl===sourceUrl&&(ecu===null||r.identity.ecu===ecu));
    if(matches.length!==1)return {code,status:matches.length===0?'unresolved':'ambiguous',candidate:null};
    return {code,status:ecu===null?'unique-source-row-ecu-unspecified':'exact-source-row',candidate:matches[0].identity};
   });
   const id=createHash('sha256').update(JSON.stringify([spec.file,spec.section,row])).digest('hex');
   if(ids.has(id))throw Error('Duplicate Hino evidence row: '+spec.file+'/'+spec.section);
   ids.add(id);
   index.push({id,sourcePackage:spec.file,section:spec.section,rowIndex,category:spec.category,ecu,variant,codes:list,sourceUrl,sourceLocator,sourceEvidence,reviewStatus:held?'held':'candidate',links,audience:'internal-editorial',publicationReady:false,serviceLimit:false,observation:row});
  }
 }
 return index;
}
export function findHinoWorkshopReferences(index:readonly HinoWorkshopReference[],query:{ecu?:string;variant:string;code?:string;includeHeld?:boolean}):HinoWorkshopReference[]{
 const ecu=query.ecu===undefined?null:norm(str(query.ecu,'query ECU')),variant=norm(str(query.variant,'query variant'));
 const code=query.code===undefined?null:norm(str(query.code,'query code'));
 if(code!==null&&!oemCode(code))throw Error('Invalid query OEM code');
 return index.filter(r=>{
  if(r.variant!==variant||(!query.includeHeld&&r.reviewStatus==='held')||(code!==null&&!r.codes.includes(code)))return false;
  if(ecu===null)return true; // Exact variant browse; unresolved ECU remains visible as null.
  if(r.ecu!==null)return r.ecu===ecu;
  // Only surface missing-ECU observations through an exact source-row link;
  // they remain explicitly marked ECU-unspecified in the result.
  return r.links.some(l=>l.candidate?.ecu===ecu&&(code===null||l.code===code));
 });
}
export function summarizeHinoWorkshopReferences(index:readonly HinoWorkshopReference[]){
 const categories:Record<Category,number>={'measurement':0,'monitor-trigger':0,'monitor-context':0,'field-context':0,'bulletin-context':0};
 const links:Record<HinoEvidenceLink['status'],number>={'exact-source-row':0,'unique-source-row-ecu-unspecified':0,'unresolved':0,'ambiguous':0,'held':0};
 for(const r of index){categories[r.category]++;for(const l of r.links)links[l.status]++;}
 return {observations:index.length,categories,held:index.filter(r=>r.reviewStatus==='held').length,links,publicationReady:false,serviceLimit:false};
}
