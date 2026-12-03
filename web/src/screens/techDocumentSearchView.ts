export type Audience='driver'|'master';
export type VehicleSelection={category:'truck'|'trailer';brandKey:string;modelKey:string;year:number|null};
export type SearchCommand={audience:Audience;words?:string;system?:string;unit?:string;
  vehicle?:VehicleSelection;component?:{make:string;model:string};page?:number};
const key=/^[a-z0-9][a-z0-9_-]{1,63}$/;
const id=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const plain=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const oneOf=<T extends string>(v:unknown,values:readonly T[]):v is T=>typeof v==='string'&&values.includes(v as T);
const date=(v:unknown):v is string=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const t=Date.parse(v+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
};
export function validDocumentVehicle(v:unknown):v is VehicleSelection{
  return object(v)&&exact(v,['category','brandKey','modelKey','year'])&&oneOf(v.category,['truck','trailer'])&&
    typeof v.brandKey==='string'&&key.test(v.brandKey)&&typeof v.modelKey==='string'&&key.test(v.modelKey)&&
    (v.year===null||integer(v.year,1900,2100));
}
export function makeDocumentSearch(audience:Audience,fields:{words:string;system:string;unit:string;componentMake:string;componentModel:string},
  vehicle:VehicleSelection|null,page=1):SearchCommand|null{
  if(!oneOf(audience,['driver','master'])||!integer(page,1,1000)||(vehicle!==null&&!validDocumentVehicle(vehicle)))return null;
  const out:SearchCommand={audience,page};
  for(const k of ['words','system','unit'] as const){
    const value=fields[k].trim();
    if(value&&!plain(value,k==='words'?200:120))return null;
    if(value)out[k]=value;
  }
  const make=fields.componentMake.trim(),model=fields.componentModel.trim();
  if(make||model){if(!plain(make,120)||!plain(model,120))return null;out.component={make,model};}
  if(vehicle)out.vehicle={...vehicle};
  return out.words||out.system||out.unit||out.component||out.vehicle?out:null;
}
export type SearchRow={id:string;title:string;kind:'truck'|'trailer'|'component';system:string;type:string;source:string;
  language:string;access:'open'|'portal';reviewedOn:string;applicability:'brand'|'model'|'component'|'vin';
  match:'reference'|'candidate'|'unknown';reasons:string[];documentRevision:null;license:null;
  vinCompatibility:'unknown';ecuCompatibility:'unknown';warning:string};
const reasons=['catalog_reference_only','model_name_match','component_name_match','model_unknown','year_unknown',
  'vin_requires_oem','installed_component_unknown','vehicle_context_missing'];
export type SearchResult={page:number;pageSize:30;total:number;hasMore:boolean;coverage:'curated_catalog_only';
  records:SearchRow[];vehicleReference:'catalog_names_only'|'none';rights:'current_link_gate'};
export function decodeDocumentSearch(raw:unknown,command:SearchCommand):SearchResult|null{
  if(!object(raw)||!exact(raw,['page','pageSize','total','hasMore','coverage','records','vehicleReference','rights'])||
    raw.page!==(command.page??1)||raw.pageSize!==30||!integer(raw.total,0,128)||typeof raw.hasMore!=='boolean'||
    raw.hasMore!==((command.page??1)*30<raw.total)||raw.coverage!=='curated_catalog_only'||raw.rights!=='current_link_gate'||
    raw.vehicleReference!==(command.vehicle?'catalog_names_only':'none')||!Array.isArray(raw.records)||
    raw.records.length!==Math.min(30,Math.max(0,raw.total-((command.page??1)-1)*30)))return null;
  const seen=new Set<string>();
  for(const r of raw.records){
    if(!object(r)||!exact(r,['id','title','kind','system','type','source','language','access','reviewedOn','applicability','match','reasons',
      'documentRevision','license','vinCompatibility','ecuCompatibility','warning'])||
      typeof r.id!=='string'||!id.test(r.id)||seen.has(r.id)||!plain(r.title,500)||!plain(r.system,200)||
      !plain(r.source,300)||!plain(r.language,40)||!plain(r.warning,2000)||!date(r.reviewedOn)||
      !oneOf(r.kind,['truck','trailer','component'])||!oneOf(r.type,['operation','maintenance','diagnostics','wiring','parts','service'])||
      !oneOf(r.access,['open','portal'])||!oneOf(r.applicability,['brand','model','component','vin'])||
      !oneOf(r.match,['reference','candidate','unknown'])||!Array.isArray(r.reasons)||r.reasons.length<1||r.reasons.length>8||
      r.reasons.some(v=>!oneOf(v,reasons))||new Set(r.reasons).size!==r.reasons.length||
      r.documentRevision!==null||r.license!==null||r.vinCompatibility!=='unknown'||r.ecuCompatibility!=='unknown')return null;
    seen.add(r.id);
  }
  return raw as unknown as SearchResult;
}
export type SourceResult={documentId:string;title:string;source:string;reviewedOn:string;techbaseRevision:string;
  recordSequence:number;documentRevision:null;license:null;rights:'current_link_gate';access:'open'|'portal';link:string;
  vinCompatibility:'unknown';ecuCompatibility:'unknown'};
function safeLink(v:unknown):v is string{
  if(!plain(v,2000))return false;
  try{
    const u=new URL(v);
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&
      !/^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(u.hostname);
  }catch{return false;}
}
export function decodeDocumentSource(raw:unknown,row:SearchRow):SourceResult|null{
  if(!object(raw)||!exact(raw,['documentId','title','source','reviewedOn','techbaseRevision','recordSequence','documentRevision','license','rights','access','link','vinCompatibility','ecuCompatibility'])||
    raw.documentId!==row.id||raw.title!==row.title||raw.source!==row.source||raw.reviewedOn!==row.reviewedOn||raw.access!==row.access||
    typeof raw.techbaseRevision!=='string'||!id.test(raw.techbaseRevision)||!integer(raw.recordSequence,1,10000)||
    raw.documentRevision!==null||raw.license!==null||raw.rights!=='current_link_gate'||!safeLink(raw.link)||
    raw.vinCompatibility!=='unknown'||raw.ecuCompatibility!=='unknown')return null;
  return raw as unknown as SourceResult;
}
export const matchLabels:Record<SearchRow['match'],string>={candidate:'Возможная применимость — требуется проверка',
  unknown:'Применимость не подтверждена',reference:'Общий справочный материал'};
export const reasonLabels:Record<string,string>={catalog_reference_only:'Справочная запись каталога',model_name_match:'Совпало название модели',
  component_name_match:'Совпало название агрегата',model_unknown:'Модификация не подтверждена',year_unknown:'Границы годов неизвестны',
  vin_requires_oem:'Нужна проверка по VIN у производителя',installed_component_unknown:'Фактически установленный блок не подтверждён',
  vehicle_context_missing:'Техника не выбрана'};
