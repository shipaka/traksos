import { searchFieldCandidates } from '../../scripts/techbaseSpecialFieldSearch.mjs';
import { techBaseAudience } from '../domain/techbase.ts';
import { bad, forbidden, type Router, type AuthedCtx } from './router.ts';

// Editorial review only. Never grant professional access based on a role or
// a subscription key. No material content, path or figure is delivered here.
const path='/api/admin/mini-research/special-field-cards';
function arg(q:URLSearchParams,key:string,max:number):string {
  const values=q.getAll(key);
  if(values.length>1)throw bad('validation','Повтор параметра '+key);
  const s=values[0]??'';
  if(s.length>max||s!==s.trim()||/[\u0000-\u001f\u007f-\u009f]/.test(s))
    throw bad('validation','Неверный параметр '+key);
  return s;
}
function findSpecialFieldCandidates(q:URLSearchParams) {
  for(const key of q.keys())if(!['query','make','model','year'].includes(key))throw bad('validation','Неизвестный параметр');
  const query=arg(q,'query',200),make=arg(q,'make',100),model=arg(q,'model',100),yearText=arg(q,'year',4);
  const year=yearText?Number(yearText):null;
  if(yearText&&(!/^\d{4}$/.test(yearText)||year===null||year<1900||year>2100))
    throw bad('validation','Неверный год');
  if(!query)throw bad('validation','Введите поисковый запрос');
  return searchFieldCandidates({query,make,model,year});
}
export function searchSpecialFieldReview(roles:readonly string[],q:URLSearchParams) {
  if(!roles.includes('admin'))throw forbidden();
  const rows=findSpecialFieldCandidates(q);
  return {publication:'research_only' as const,records:rows.map(r=>({
    id:r.id,category:r.category,subcategory:r.subcategory,make:r.make,model:r.model,
    year:r.year,observedBuildMonth:r.observedBuildMonth,engine:r.engine,title:r.title,
    status:r.status,sourceIssue:r.sourceIssue,sourceDate:r.sourceDate,scopeNote:r.scopeNote
  }))};
}
export function registerSpecialFieldReviewRoutes(r:Router,enabled=false) {
  if(!enabled)return;
  r.get(path,['admin'],(c:AuthedCtx)=>{
    if(!c.user.roles.includes('admin'))throw forbidden();
    return searchSpecialFieldReview(c.user.roles,c.query);
  });
}

// Only the owner's explicit field observations are released as basic reference
// facts. This allow-list never promotes the full editorial material to approved,
// never exposes file paths, and does not rely on a role/key as proof of Mini Pro.
const BASIC_FIELD_OBSERVATIONS = {
  'goodeng-gs420-ls-202305-fu6': {
    fuse:'FU6', ratingA:15, factoryLabel:'发动机 (Двигатель)', wireLabel:'L4',
    consumers:['Передний стеклоочиститель','Задний стеклоочиститель','Омыватель','Верхний плафон кабины'],
    powerNote:'Питание цепи стеклоочистителей наблюдалось при выключенном переключателе; состояние при выключенном зажигании не проверялось.',
    wiringNote:'У FU6 отмечены три провода L4. Трасса, разъёмы, контакты и причина перегорания не установлены.'
  }
} as const;
export function searchSpecialFieldBasic(q:URLSearchParams) {
  const rows=findSpecialFieldCandidates(q).flatMap(r=>{
    if(r.id!=='goodeng-gs420-ls-202305-fu6')return [];
    const facts=BASIC_FIELD_OBSERVATIONS[r.id];
    return [{
      id:r.id,category:r.category,subcategory:r.subcategory,make:r.make,model:r.model,
      year:r.year,observedBuildMonth:r.observedBuildMonth,engine:r.engine,title:r.title,
      sourceDate:r.sourceDate,scopeNote:r.scopeNote,
      status:'field_observation' as const,fullGuidanceAvailable:false as const,
      ...facts,consumers:[...facts.consumers]
    }];
  });
  return {publication:'basic_field_observations' as const,records:rows};
}
export function searchSpecialFieldBasicForRoles(roles:readonly string[],q:URLSearchParams){
  if(!techBaseAudience(roles).includes('master'))throw forbidden();
  return searchSpecialFieldBasic(q);
}
export function registerSpecialFieldBasicRoutes(r:Router){
  r.get('/api/techbase/special-field-cards',true,(c:AuthedCtx)=>searchSpecialFieldBasicForRoles(c.user.roles,c.query));
}
