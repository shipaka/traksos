import { searchFieldCandidates } from '../../scripts/techbaseSpecialFieldSearch.mjs';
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
export function searchSpecialFieldReview(roles:readonly string[],q:URLSearchParams) {
  if(!roles.includes('admin'))throw forbidden();
  for(const key of q.keys())if(!['query','make','model','year'].includes(key))throw bad('validation','Неизвестный параметр');
  const query=arg(q,'query',200),make=arg(q,'make',100),model=arg(q,'model',100),yearText=arg(q,'year',4);
  const year=yearText?Number(yearText):null;
  if(yearText&&(!/^\d{4}$/.test(yearText)||year===null||year<1900||year>2100))
    throw bad('validation','Неверный год');
  if(!query)throw bad('validation','Введите поисковый запрос');
  const rows=searchFieldCandidates({query,make,model,year});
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
