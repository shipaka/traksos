import {techBaseAudience,techBaseForRoles,type TechAudience,type TechDocument,type TechKind} from './techbase.ts';
import {normalizeAlias} from './vehicleReference.ts';

export type DocumentScope={kind:TechKind;make:string;model:string;year:number|null};
/** Only the search context, never a proof of vehicle identity or installed ECU.
 * VIN and ECU serial numbers do not belong in this public-source search. */
export type DocumentQuery={audience:TechAudience;system?:string;unit?:string;words?:string;
  vehicle?:DocumentScope;component?:{make:string;model:string};page?:number};
export type DocumentMatch='reference'|'candidate'|'unknown';
type Reason='catalog_reference_only'|'model_name_match'|'component_name_match'|'model_unknown'|
  'year_unknown'|'vin_requires_oem'|'installed_component_unknown'|'vehicle_context_missing';
export type DocumentSearchRow={id:string;title:string;kind:TechKind;system:string;type:TechDocument['type'];
  source:string;language:string;access:TechDocument['access'];reviewedOn:string;
  applicability:TechDocument['applicability'];match:DocumentMatch;reasons:Reason[];
  documentRevision:null;license:null;vinCompatibility:'unknown';ecuCompatibility:'unknown';
  link:string|null;warning:string};
function plain(v:unknown,max=120):string{
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))throw Error('invalid_document_query');
  return normalizeAlias(v);
}
function exact(a:string|null,b:string){return a!==null&&normalizeAlias(a)===normalizeAlias(b);}
function names(d:TechDocument,model:string){return d.models.some(m=>exact(m,model));}
function validate(q:DocumentQuery){
  if(!q||!['driver','master'].includes(q.audience))throw Error('invalid_document_query');
  if(q.system!==undefined)plain(q.system);
  if(q.unit!==undefined)plain(q.unit);
  if(q.words!==undefined)plain(q.words,200);
  if(q.vehicle){
    if(!['truck','trailer'].includes(q.vehicle.kind))throw Error('invalid_document_query');
    plain(q.vehicle.make);plain(q.vehicle.model);
    if(q.vehicle.year!==null&&(!Number.isInteger(q.vehicle.year)||q.vehicle.year<1900||q.vehicle.year>2100))throw Error('invalid_document_query');
  }
  if(q.component){plain(q.component.make);plain(q.component.model);}
  if(q.page!==undefined&&(!Number.isInteger(q.page)||q.page<1||q.page>1000))throw Error('invalid_document_query');
  if(!q.system&&!q.unit&&!q.words&&!q.vehicle&&!q.component)throw Error('invalid_document_query');
}
/** Only HTTPS source links already in the existing curated catalogue.
 * No document download, proxy, new URL construction, VIN query or scraping.
 * Current source/rights revocation is a separate mandatory delivery policy. */
export function safeTechDocumentLink(raw:string):string|null{
  try{
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.username||u.password||!u.hostname||u.port||
      !u.hostname.includes('.')||/^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(u.hostname))return null;
    return raw;
  }catch{return null;}
}
function classify(d:TechDocument,q:DocumentQuery):{match:DocumentMatch;reasons:Reason[]}|null{
  if(d.kind==='component'){
    if(!q.component)return {match:'unknown',reasons:['installed_component_unknown']};
    if(!exact(d.componentMake,q.component.make))return null;
    if(d.models.length&&!names(d,q.component.model))return null;
    return d.models.length?{match:'candidate',reasons:['component_name_match','installed_component_unknown']}:
      {match:'unknown',reasons:['model_unknown','installed_component_unknown']};
  }
  // An explicit component-only query must not return unrelated vehicle manuals.
  if(q.component&&!q.vehicle)return null;
  if(!q.vehicle)return {match:'reference',reasons:['vehicle_context_missing']};
  const v=q.vehicle;
  if(d.kind!==v.kind||!exact(d.vehicleMake,v.make))return null;
  if(d.models.length&&!names(d,v.model))return null;
  if(v.year!==null&&((d.modelYearFrom!==undefined&&v.year<d.modelYearFrom)||(d.modelYearTo!==undefined&&v.year>d.modelYearTo)))return null;
  const reasons:Reason[]=[];
  if(d.models.length)reasons.push('model_name_match');else reasons.push('model_unknown');
  if(v.year===null||d.modelYearFrom===undefined||d.modelYearTo===undefined)reasons.push('year_unknown');
  if(d.applicability==='vin')reasons.push('vin_requires_oem');
  return {match:d.models.length&&d.applicability==='model'?'candidate':'unknown',reasons};
}
function tokens(s:string){return normalizeAlias(s).split(/\s+/u).filter(Boolean);}
const score:Record<DocumentMatch,number>={candidate:0,unknown:1,reference:2};
/** Search the already role-filtered canonical catalog. No shadow registry.
 * All rows are links/references; even a model candidate is not verified fit.
 * reviewedOn is a catalog review date, not the manufacturer's revision date.
 * Caller must revalidate current actor and source rights before disclosure. */
export function searchTechDocuments(roles:readonly string[],q:DocumentQuery,authorizedIds?:ReadonlySet<string>){
  validate(q);
  if(!techBaseAudience(roles).includes(q.audience))throw Error('document_audience_forbidden');
  const matches:DocumentSearchRow[]=[];
  const words=q.words?tokens(q.words):[];
  for(const d of techBaseForRoles(roles,q.audience)){
    if(authorizedIds!==undefined&&!authorizedIds.has(d.id))continue;
    if(q.system&&!exact(d.system,q.system))continue;
    if(q.unit&&!([d.componentMake??'',...d.models].some(m=>exact(m,q.unit))))continue;
    const hay=normalizeAlias([d.title,d.system,d.source,d.vehicleMake,d.componentMake,...d.models].join(' '));
    if(words.some(w=>!hay.includes(w)))continue;
    const c=classify(d,q);
    if(!c)continue;
    matches.push({id:d.id,title:d.title,kind:d.kind,system:d.system,type:d.type,source:d.source,language:d.language,
      access:d.access,reviewedOn:d.reviewedOn,applicability:d.applicability,match:c.match,reasons:c.reasons,
      documentRevision:null,license:null,vinCompatibility:'unknown',ecuCompatibility:'unknown',
      link:safeTechDocumentLink(d.url),warning:d.warning});
  }
  matches.sort((a,b)=>score[a.match]-score[b.match]||a.title.localeCompare(b.title,'ru')||a.id.localeCompare(b.id,'en'));
  const page=q.page??1,pageSize=30;
  return {page,pageSize,total:matches.length,hasMore:page*pageSize<matches.length,
    coverage:'curated_catalog_only' as const,records:matches.slice((page-1)*pageSize,page*pageSize)};
}
