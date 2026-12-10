// Internal evidence inventory only; never resolve vehicle fitment or command routes from these observations.
import {createHash} from 'node:crypto';
type Row=Readonly<Record<string,unknown>>;
type Category='ecu'|'component'|'manual'|'calibration'|'system'|'service-specification'|'bulletin'|'electrical'|'chassis';
type Spec={file:string;section:string;category:Category;research?:true};
const candidate=(file:string)=>'server/data/dtc-candidates/hino-'+file+'-20261207.json';
const research=(file:string)=>'mini-diagnostic/docs/research-data/hino-'+file+'-20261207.json';
const n04=candidate('n04c-2007-2009'),hist=candidate('n04c-e13c'),modern=candidate('modern-oem-corrections'),dcu=candidate('dcu-oem-corrections'),vcs=candidate('vcs-hybrid-dcu'),monitor=candidate('oem-monitor-scr');
const specs:readonly Spec[]=[
 {file:n04,section:'ecu_observations',category:'ecu'},
 ...[n04,hist,modern,dcu,vcs,monitor].map(file=>({file,section:'component_observations',category:'component' as const})),
 {file:modern,section:'manual_applicability_observations',category:'manual'},
 {file:modern,section:'service_specifications',category:'service-specification'},
 ...[dcu,vcs,monitor].map(file=>({file,section:'calibration_observations',category:'calibration' as const})),
 {file:vcs,section:'system_observations',category:'system'},
 ...[candidate('abs-transmission'),candidate('j08e-denso-gap')].map(file=>({file,section:'source_updates',category:'bulletin' as const})),
 {file:research('n04ctf-electrical-r5'),section:'records',category:'electrical',research:true},
 {file:research('truck-r4'),section:'manual_index',category:'manual',research:true},
 {file:research('truck-r9'),section:'regional_manual_groups',category:'manual',research:true}
];
const researchSchemas=new Map([[research('n04ctf-electrical-r5'),'traksos-research-hino-electrical-r5'],[research('truck-r4'),'traksos-research-hino-r4'],[research('truck-r9'),'traksos-research-hino-r9']]);
const chassisFile='mini-diagnostic/docs/hino-russian-chassis-source-audit-2026-12-07.md';
export const HINO_EQUIPMENT_FILES=Object.freeze([...new Set([...specs.map(s=>s.file),chassisFile])]);
function object(v:unknown):Row{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid Hino equipment row');return v as Row;}
function txt(v:unknown,label:string):string{if(typeof v!=='string'||!v.trim()||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid Hino equipment '+label);return v.trim();}
function url(v:unknown):string{const s=txt(v,'source'),u=new URL(s);if(u.protocol!=='https:'||u.username||u.password)throw Error('Invalid Hino equipment URL');return s;}
const norm=(s:string)=>s.trim().toUpperCase();
type IdentifierKind='chassis'|'family'|'engine'|'manual'|'part'|'denso-series'|'calibration'|'system'|'connector'|'bulletin'|'electrical-id';
type Identifier={kind:IdentifierKind;value:string};
export type EquipmentReference={id:string;category:Category;sourceFile:string;section:string;rowIndex:number;sourceUrl:string;sourceLocator:string|null;sourceContext:string|null;identifiers:readonly Identifier[];scope:string|null;observation:Row;audience:'internal-editorial';publicationReady:false;fitmentVerified:false;pinoutVerified:false;serviceLimit:false};
function identifiers(row:Row,category:Category):Identifier[]{
 const list:Identifier[]=[];
 function add(kind:IdentifierKind,value:unknown){if(value===null||value===undefined||value==='')return;const values=Array.isArray(value)?value:[value];for(const v of values){const item={kind,value:norm(txt(v,kind))};if(!list.some(x=>x.kind===item.kind&&x.value===item.value))list.push(item);}}
 add('engine',row.engine);add('engine',row.engines);
 add('manual',row.manual);add('manual',row.document);
 add('part',row.manufacturer_part);add('part',row.hino);
 if(category==='calibration'){add('calibration',row.part);add('calibration',row.calibration);}
 else add('part',row.part);
 add('denso-series',row.denso_series);add('denso-series',row.denso);
 add('system',row.system);add('connector',row.connector);add('bulletin',row.bulletin);
 if(category==='electrical')add('electrical-id',row.id);
 if(category==='chassis'){add('chassis',row.chassis);add('family',row.family);}
 // Regional manual chassis labels are not exact vehicle configuration identities.
 return list;
}
function make(file:string,section:string,rowIndex:number,category:Category,row:Row,sourceUrl:string,sourceLocator:string|null,sourceContext:string|null,scope:string|null):EquipmentReference{
 const id=createHash('sha256').update(JSON.stringify([file,section,row])).digest('hex');
 return {id,category,sourceFile:file,section,rowIndex,sourceUrl,sourceLocator,sourceContext,identifiers:identifiers(row,category),scope,observation:row,audience:'internal-editorial',publicationReady:false,fitmentVerified:false,pinoutVerified:false,serviceLimit:false};
}
function parseChassis(raw:string):EquipmentReference[]{
 let group:string|null=null,source:string|null=null,family:string|null=null,inside=false;
 const out:EquipmentReference[]=[];
 for(const [i,line] of raw.split(/\r?\n/).entries()){
  if(line==='## Exact Russian-market chassis evidence'){inside=true;continue;}
  if(inside&&line.startsWith('## '))break;
  if(!inside)continue;
  if(line.startsWith('### ')){
   group=line.slice(4).trim();const m=/^Hino (300|500|700) (XZU6|XZU7|GD|GH|FM|FS)\b/.exec(group);
   if(!m)throw Error('Unexpected Hino chassis group');
   family=m[1]+' '+m[2];source=null;continue;
  }
  if(line.startsWith('Source: ')){source=url(line.slice(8));continue;}
  if(!line.startsWith('|')||line.startsWith('|---')||line.startsWith('| Full chassis label'))continue;
  const cells=line.split('|').slice(1,-1).map(s=>s.trim());
  if(cells.length!==3||!group||!family||!source||! /^[A-Z0-9]+-[A-Z0-9]+$/.test(cells[0])||! /^\d+(?:\+\d+)?$/.test(cells[1]))throw Error('Malformed chassis evidence row');
  const row={chassis:cells[0],family,market:'Russia',wheelbaseMmLiteral:cells[1],explicitEvidence:cells[2],group};
  out.push(make(chassisFile,'chassis-table',i,'chassis',row,source,'table row '+(i+1),group,group));
 }
 if(out.length===0||new Set(out.map(x=>x.observation.chassis)).size!==out.length)throw Error('Missing or duplicate chassis labels');
 return out;
}
export function buildHinoEquipmentReferences(files:ReadonlyMap<string,string>):EquipmentReference[]{
 const docs=new Map<string,Row>();
 for(const file of HINO_EQUIPMENT_FILES){const raw=files.get(file);if(raw===undefined)throw Error('Missing Hino equipment source: '+file);if(file!==chassisFile){const d=object(JSON.parse(raw));if(d.schema!==(researchSchemas.get(file)??1))throw Error('Unexpected equipment schema');docs.set(file,d);}}
 const out:EquipmentReference[]=[];
 for(const spec of specs){
  const doc=docs.get(spec.file)!;if(spec.research&&doc.status!=='research_only_not_importable')throw Error('Unexpected research status');
  const rows=doc[spec.section];if(!Array.isArray(rows))throw Error('Missing equipment section');
  for(const [i,value] of rows.entries()){
   const row=object(value);if(spec.research&&row.publish!==false)throw Error('Unexpected publication status');
   let sourceUrl:string,locator:string|null=null,context:string|null=null;
   if(spec.category==='electrical'){
    const src=object(row.source);sourceUrl=url(src.url);locator='printed page '+txt(String(src.printedPage),'page')+'; PDF index '+txt(String(src.pdfIndex),'index');
    if(!Array.isArray(row.ecuTerminals)||row.ecuTerminals.some(p=>!Number.isInteger(p)||p<1||p>135))throw Error('Invalid historical terminal observation');
   }else if(spec.research){
    const src=object(object(doc.sources)[txt(row.source,'source key')]);sourceUrl=url(src.url);
    locator=row.locator===undefined?null:txt(row.locator,'locator');context=txt(src.scope,'source context');
    if(row.url!==undefined)url(row.url); // target URL retained, not asserted fetched
   }else{
    sourceUrl=url(row.source??doc.source);
    locator=row.locator===undefined?null:txt(row.locator,'locator');
    if(!locator&&spec.category!=='bulletin')throw Error('Missing equipment locator');
    if(typeof doc.variant==='string')context=txt(doc.variant,'source context');
   }
   const scopeValue=[row.variant,row.scope,doc.variant].find(v=>typeof v==='string'&&v.trim());
   const scope=typeof scopeValue==='string'&&scopeValue.trim()?txt(scopeValue,'scope'):null;
   out.push(make(spec.file,spec.section,i,spec.category,row,sourceUrl,locator,context,scope));
  }
 }
 out.push(...parseChassis(files.get(chassisFile)!));
 if(new Set(out.map(r=>r.id)).size!==out.length)throw Error('Duplicate Hino equipment observation');
 return out;
}
// Exact namespace + literal identifier, no wildcard expansion or transitive part joins.
export function findHinoEquipmentReferences(index:readonly EquipmentReference[],q:{kind:IdentifierKind;value:string;scope?:string}):EquipmentReference[]{
 const value=norm(txt(q.value,'query identifier')),scope=q.scope===undefined?null:norm(txt(q.scope,'query scope'));
 return index.filter(r=>(scope===null||(r.scope!==null&&norm(r.scope)===scope))&&r.identifiers.some(i=>i.kind===q.kind&&i.value===value));
}
export function summarizeHinoEquipmentReferences(index:readonly EquipmentReference[]){
 const categories:Record<Category,number>={ecu:0,component:0,manual:0,calibration:0,system:0,'service-specification':0,bulletin:0,electrical:0,chassis:0};
 for(const r of index)categories[r.category]++;
 return {observations:index.length,categories,publicationReady:false,fitmentVerified:false,pinoutVerified:false,serviceLimit:false};
}
