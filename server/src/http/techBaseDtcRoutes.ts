import type { Queryable } from '../db/index.ts';
import { techBaseAudience } from '../domain/techbase.ts';
import { readPublishedDtc, type DtcSearchScope } from '../domain/sharedDtcCatalog.ts';
import { bad, forbidden, type Router, type AuthedCtx } from './router.ts';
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
  const scope:DtcSearchScope={audience};
  if(code)scope.code=code;
  if(kind||make||model){
    if((kind!=='truck'&&kind!=='trailer'&&kind!=='component')||!make||!model)
      throw bad('validation','Укажите тип техники, марку и модель');
    scope.vehicle={kind,make,model};
  }
  if(!scope.code&&!scope.vehicle)throw bad('validation','Введите код ошибки или выберите модель');
  const p=value(q,'page',6)||'1',page=Number(p);
  if(!/^\d+$/.test(p)||!Number.isSafeInteger(page)||page<1||page>10000)throw bad('validation','Неверная страница');
  return {scope,page};
}
export async function searchTechBaseDtc(db:Queryable,roles:string[],q:URLSearchParams){
  const {scope,page}=parseDtcSearch(q,roles);
  const rows=await readPublishedDtc(db,roles,scope);
  const matches=rows.filter(r=>r.audience===scope.audience &&
    (!scope.code||r.code.toUpperCase()===scope.code.toUpperCase()) &&
    (!scope.vehicle||r.applicability.some(a=>a.vehicle_kind===scope.vehicle!.kind &&
      a.vehicle_make.toLowerCase()===scope.vehicle!.make.toLowerCase() &&
      a.vehicle_model.toLowerCase()===scope.vehicle!.model.toLowerCase())));
  const size=50;
  return {page,pageSize:size,total:matches.length,hasMore:page*size<matches.length,records:matches.slice((page-1)*size,page*size)};
}
export function registerTechBaseDtcRoutes(r:Router,db:Queryable){
  r.get('/api/techbase/dtc',true,(c:AuthedCtx)=>searchTechBaseDtc(db,c.user.roles,c.query));
}
