import type { Queryable } from '../db/index.ts';
import { techBaseAudience, techBaseDtcLinkCandidates } from '../domain/techbase.ts';
import { readPublishedDtc, matchesDtcSearchAssociation, matchesVehicle, type DtcSearchScope } from '../domain/sharedDtcCatalog.ts';
import { bad, forbidden, type Router, type AuthedCtx } from './router.ts';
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
export function registerTechBaseDtcRoutes(r:Router,db:Queryable){
  r.get('/api/techbase/dtc',true,(c:AuthedCtx)=>searchTechBaseDtc(db,c.user.roles,c.query));
}
