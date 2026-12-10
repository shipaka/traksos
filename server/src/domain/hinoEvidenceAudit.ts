// Read-only internal editorial audit. Source citations are not vehicle applicability.
import type {EquipmentReference} from './hinoEquipmentReferences.ts';
import type {HinoWorkshopReference} from './hinoWorkshopReferences.ts';
type View='workshop'|'equipment';
type Entry={view:View;id:string;file:string;section:string;rowIndex:number;sourceUrl:string;sourceLocator:string|null;observation:Readonly<Record<string,unknown>>;held:boolean};
type Group={key:string;rows:readonly string[]};
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
// Source JSON object property ordering is not evidence; array ordering is preserved.
function stable(v:unknown):string{
 if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number')return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(stable).join(',')+']';
 if(v&&typeof v==='object'){const row=v as Record<string,unknown>;return '{'+Object.keys(row).sort(order).map(k=>JSON.stringify(k)+':'+stable(row[k])).join(',')+'}';}
 throw Error('Unsupported Hino evidence payload');
}
function physicalKey(e:Entry){return JSON.stringify([e.file,e.section,e.rowIndex]);}
function groups(map:Map<string,Set<string>>):Group[]{
 return [...map].filter(([,rows])=>rows.size>1).sort(([a],[b])=>order(a,b)).map(([key,rows])=>({key,rows:[...rows].sort(order)}));
}
function append(map:Map<string,Set<string>>,key:string,row:string){
 const set=map.get(key)??new Set<string>();set.add(row);map.set(key,set);
}
export function auditHinoEvidence(workshop:readonly HinoWorkshopReference[],equipment:readonly EquipmentReference[]){
 const entries:Entry[]=[];
 for(const r of workshop){
  if(r.audience!=='internal-editorial'||r.publicationReady!==false||r.serviceLimit!==false)throw Error('Unsafe workshop evidence flags');
  entries.push({view:'workshop',id:r.id,file:'server/data/dtc-candidates/'+r.sourcePackage,section:r.section,rowIndex:r.rowIndex,sourceUrl:r.sourceUrl,sourceLocator:r.sourceLocator,observation:r.observation,held:r.reviewStatus==='held'});
 }
 for(const r of equipment){
  if(r.audience!=='internal-editorial'||r.publicationReady!==false||r.fitmentVerified!==false||r.pinoutVerified!==false||r.serviceLimit!==false)throw Error('Unsafe equipment evidence flags');
  entries.push({view:'equipment',id:r.id,file:r.sourceFile,section:r.section,rowIndex:r.rowIndex,sourceUrl:r.sourceUrl,sourceLocator:r.sourceLocator,observation:r.observation,held:false});
 }
 const rows=new Map<string,{signature:string;entries:Entry[]}>();
 const viewIds=new Set<string>(),payloads=new Map<string,Set<string>>(),citations=new Map<string,Set<string>>(),sources=new Set<string>();
 for(const e of entries){
  if(!Number.isSafeInteger(e.rowIndex)||e.rowIndex<0)throw Error('Invalid Hino source row index');
  const viewId=JSON.stringify([e.view,e.id]);
  if(viewIds.has(viewId))throw Error('Duplicate Hino evidence identity in view');viewIds.add(viewId);
  const key=physicalKey(e),signature=stable([e.sourceUrl,e.sourceLocator,e.observation]),existing=rows.get(key);
  if(existing){
   if(existing.signature!==signature)throw Error('Conflicting Hino evidence for physical source row: '+key);
   if(existing.entries.some(x=>x.view===e.view))throw Error('Duplicate physical source row in Hino view: '+key);
   existing.entries.push(e);
  }else rows.set(key,{signature,entries:[e]});
  sources.add(e.sourceUrl);
  append(payloads,stable([e.sourceUrl,e.observation]),key);
  // A shared page/section is only a shared citation, never a deduplication rule.
  if(e.sourceLocator!==null)append(citations,JSON.stringify([e.sourceUrl,e.sourceLocator]),key);
 }
 const sharedRows=[...rows].filter(([,r])=>r.entries.length>1).map(([key])=>key).sort(order);
 const heldRows=[...rows].filter(([,r])=>r.entries.some(e=>e.held)).map(([key])=>key).sort(order);
 const repeatedPayloads=groups(payloads).map(g=>({rows:g.rows})); // do not echo raw observations
 return {
  audience:'internal-editorial' as const,publicationReady:false as const,serviceLimit:false as const,fitmentVerified:false as const,pinoutVerified:false as const,
  counts:{workshop:workshop.length,equipment:equipment.length,viewEntries:entries.length,physicalSourceRows:rows.size,sharedPhysicalRows:sharedRows.length,heldPhysicalRows:heldRows.length,sourceUrls:sources.size,repeatedPayloadGroups:repeatedPayloads.length,sharedCitationGroups:groups(citations).length},
  sharedRows,heldRows,repeatedPayloads:repeatedPayloads.sort((a,b)=>order(JSON.stringify(a.rows),JSON.stringify(b.rows))),sharedCitations:groups(citations)
 };
}
