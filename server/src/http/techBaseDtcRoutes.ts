import type { Queryable } from '../db/index.ts';
import { techBaseAudience, techBaseDtcLinkCandidates, techBaseIllustratedVersionForRoles, techBaseModelReferencesForOrder } from '../domain/techbase.ts';
import { readPublishedDtc, matchesDtcSearchAssociation, matchesVehicle, type DtcSearchScope, type DtcKey } from '../domain/sharedDtcCatalog.ts';
import { bad, forbidden, notFound, type Router, type AuthedCtx } from './router.ts';
import { groupDtc, type DtcGroup } from '../domain/sharedDtcGroups.ts';
function value(q:URLSearchParams,k:string,max:number):string {
  const values=q.getAll(k);
  if(values.length>1)throw bad('validation','Повтор параметра '+k);
  const v=(values[0]??'').trim();
  if(v.length>max || /[\u0000-\u001f\u007f]/.test(v))throw bad('validation','Неверный параметр '+k);
  return v;
}
export function parseDtcSearch(q:URLSearchParams,roles:string[]) {
  const audience=value(q,'audience',12)||'driver';
  if(audience!=='driver'&&audience!=='master')throw bad('audience','Неизвестный раздел ТехБазы');
  if(!techBaseAudience(roles).includes(audience))throw forbidden();
  const code=value(q,'code',120),kind=value(q,'kind',12),make=value(q,'make',120),model=value(q,'model',120);
  const year=value(q,'year',4),generation=value(q,'generation',120),variant=value(q,'variant',120);
  if(year&&(!/^\d{4}$/.test(year)||Number(year)<1900||Number(year)>2100))throw bad('validation','Неверный год');
  const scope:DtcSearchScope={audience};
  if(code)scope.code=code;
  if(kind||make||model||year||generation||variant){
    if((kind!=='truck'&&kind!=='trailer'&&kind!=='component')||!make||!model)
      throw bad('validation','Укажите тип техники, марку и модель');
    scope.vehicle={kind,make,model,...(year?{year:Number(year)}:{}),...(generation?{generation}:{}),...(variant?{variant}:{})};
  }
  if(!scope.code&&!scope.vehicle)throw bad('validation','Введите код ошибки или выберите модель');
  const p=value(q,'page',6)||'1',page=Number(p);
  if(!/^\d+$/.test(p)||!Number.isSafeInteger(page)||page<1||page>10000)throw bad('validation','Неверная страница');
  const group=value(q,'group',2000);
  return {scope,page,group};
}
export async function searchTechBaseDtc(db:Queryable,roles:string[],q:URLSearchParams){
  const {scope,page,group}=parseDtcSearch(q,roles);
  const rows=await readPublishedDtc(db,roles,scope);
  const matches=rows.filter(r=>r.audience===scope.audience &&
    (!scope.code||r.code.toUpperCase()===scope.code.toUpperCase()) &&
    (!scope.vehicle||r.applicability.some(a=>matchesDtcSearchAssociation(a,scope.vehicle!))));
  const catalog=groupDtc(matches,scope.vehicle);
  const selected=group?catalog.find(g=>g.group.id===group):undefined;
  const filtered=group?(selected?.records??[]):matches;
  const groups:DtcGroup[]=catalog.map(g=>g.group);
  const size=50;
  const {vehicle,code}=scope;
  // A general code/model search is only a list of candidates, not evidence for a specific diagram.
  const linkable=code&&vehicle&&vehicle.year!==undefined?techBaseDtcLinkCandidates(roles,scope.audience):[];
  const records=filtered.slice((page-1)*size,page*size).map(record=>{
    if(!vehicle||vehicle.year===undefined||!linkable.length)return record;
    const eq=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
    const relatedMaterials=linkable.flatMap(({doc,version,bindings})=>{
      const year=vehicle.year!;
      const relevant=doc.kind===vehicle.kind&&eq(doc.vehicleMake??doc.componentMake??'',vehicle.make)&&
        doc.models.some(model=>eq(model,vehicle.model))&&doc.modelYearFrom!==undefined&&doc.modelYearTo!==undefined&&
        year>=doc.modelYearFrom&&year<=doc.modelYearTo;
      if(!relevant||!bindings.some(link=>link.recordId===record.id&&link.recordRevision===record.revision&&
        record.applicability.some(a=>a.id===link.applicabilityId&&matchesVehicle(a,vehicle)&&
          eq(a.system_name,doc.system)&&(!group||selected?.group.system===a.system_name.trim()))))return [];
      return [{id:doc.id,version,label:doc.title}];
    });
    return relatedMaterials.length?{...record,relatedMaterials}:record;
  });
  return {page,pageSize:size,total:filtered.length,unfilteredTotal:matches.length,groups,
    hasMore:page*size<filtered.length,records};
}
const eqField=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
function materialDtcKey(id:string):DtcKey|null{
  try{
    const p:unknown=JSON.parse(id);
    if(!Array.isArray(p)||p.length!==4||!p.every(x=>typeof x==='string'&&x.length>0&&x.length<=160))return null;
    const [protocol,make,ecu,code]=p;
    return {protocol,make,ecu,code};
  }catch{return null;}
}

/** Reverse the same versioned editorial relation, not a fuzzy code search. */
export async function readTechMaterialDtc(db:Queryable,roles:string[],id:string,version:string,q:URLSearchParams){
  const audience=value(q,'audience',12);
  if(audience!=='driver'&&audience!=='master')throw bad('audience','Неизвестный раздел ТехБазы');
  if(!techBaseAudience(roles).includes(audience))throw forbidden();
  if(!/^[a-z0-9][a-z0-9-]{0,95}$/.test(id)||!/^r[1-9][0-9]{0,5}$/.test(version))
    throw bad('validation','Неверный ID или версия материала');
  if(!techBaseIllustratedVersionForRoles(roles,audience,id,version))throw notFound('Материал этой версии недоступен');
  const related=techBaseDtcLinkCandidates(roles,audience).find(x=>x.doc.id===id&&x.version===version);
  if(!related)return {id,version,audience,codes:[]};
  const {doc,bindings}=related;
  if(doc.modelYearFrom===undefined||doc.modelYearTo===undefined)return {id,version,audience,codes:[]};
  if(bindings.length>40)throw bad('validation','Для этого материала требуется редакционная разбивка кодов');
  const unique=[...new Set(bindings.map(link=>link.recordId))];
  const keys=unique.map(materialDtcKey).filter((k):k is DtcKey=>k!==null);
  const records=await readPublishedDtc(db,roles,{audience,exactKeys:keys});
  const byId=new Map(records.map(row=>[row.id,row]));
  const seen=new Set<string>();
  const codes=bindings.flatMap(binding=>{
    const row=byId.get(binding.recordId);
    if(!row||row.revision!==binding.recordRevision)return [];
    const scope=row.applicability.find(a=>a.id===binding.applicabilityId);
    if(!scope||!scope.evidence_url.trim()||scope.vehicle_kind!==doc.kind||
      !eqField(scope.vehicle_make,doc.vehicleMake??doc.componentMake??'')||
      !doc.models.some(model=>eqField(scope.vehicle_model,model))||!eqField(scope.system_name,doc.system)||
      scope.year_from===null||scope.year_to===null)return [];
    const from=Math.max(doc.modelYearFrom!,scope.year_from),to=Math.min(doc.modelYearTo!,scope.year_to);
    if(from>to)return [];
    const key=JSON.stringify([row.id,scope.id]);
    if(seen.has(key))return [];
    seen.add(key);
    return [{key,code:row.code,ecu:row.ecu,protocol:row.protocol,title:row.title_ru||row.title_en,
      detail:row.title_ru?row.detail_ru:(row.detail_en??row.detail_ru),make:scope.vehicle_make,model:scope.vehicle_model,
      system:scope.system_name,generation:scope.generation,variant:scope.component_variant,from,to}];
  });
  return {id,version,audience,codes};
}

type OrderScope={id:string;brand:string|null;model:string|null;year:number|null;service:string};
export async function readOrderTechBase(db:Queryable,userId:string,id:string){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    throw notFound('Контекст заявки недоступен');
  // One scoped SELECT: current assignment, current role profile and the
  // order's saved vehicle fields. A changed garage is not the order itself.
  const row=await db.one<OrderScope>(
    `select o.id,o.brand,o.model,o.year,o.service from orders o
       join performer_profiles p on p.user_id=o.performer_id
      where o.id=$1 and o.performer_id=$2 and o.status in ('arrived','working')
        and p.kind='master' and o.service not in ('tow','consult') and o.service=any(p.specialties)
        and not exists (select 1 from order_unilateral_closures u
           where u.order_id=o.id and u.status in ('pending_client','disputed'))`,[id,userId]);
  if(!row)throw notFound('Контекст заявки недоступен');
  const brand=row.brand?.trim()??'',model=row.model?.trim()??'',year=row.year;
  const context=brand&&model&&typeof year==='number'&&Number.isInteger(year)&&year>=1900&&year<=2100
    ?{make:brand,model,year}:null;
  return {id:row.id,context,materials:context?techBaseModelReferencesForOrder(context.make,context.model,context.year,row.service):[]};
}

export function registerTechBaseDtcRoutes(r:Router,db:Queryable){
  r.get('/api/techbase/orders/:id/materials',['master'],(c:AuthedCtx)=>readOrderTechBase(db,c.user.id,c.params.id));
  r.get('/api/techbase/dtc',true,(c:AuthedCtx)=>searchTechBaseDtc(db,c.user.roles,c.query));
  r.get('/api/techbase/materials/:id/:version/codes',true,(c:AuthedCtx)=>
    readTechMaterialDtc(db,c.user.roles,c.params.id,c.params.version,c.query));
}
