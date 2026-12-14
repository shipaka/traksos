import type { Queryable } from '../db/index.ts';
import { techBaseAudience } from '../domain/techbase.ts';
import { readPublishedDtc, matchesDtcSearchAssociation, matchesVehicle, type DtcSearchScope, type PublishedDtc } from '../domain/sharedDtcCatalog.ts';
import { bad, forbidden, type Router, type AuthedCtx } from './router.ts';
import { groupDtc, type DtcGroup } from '../domain/sharedDtcGroups.ts';
import { matchPublishedDtcDiscussion } from '../domain/techBaseDtcDiscussionScope.ts';

type DiscussionScope=Parameters<typeof matchPublishedDtcDiscussion>[1];
type DiscussionFixture={accountId:string};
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
export async function searchTechBaseDtc(db:Queryable,roles:string[],q:URLSearchParams,discussionFixture?:DiscussionFixture){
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
  const records=filtered.slice((page-1)*size,page*size);
  return {page,pageSize:size,total:filtered.length,unfilteredTotal:matches.length,groups,
    hasMore:page*size<filtered.length,records:discussionFixture?await attachDiscussion(db,roles,scope,records,discussionFixture):records};
}

async function attachDiscussion(db:Queryable,roles:string[],search:DtcSearchScope,records:PublishedDtc[],fixture:DiscussionFixture){
  const v=search.vehicle;
  if(!search.code||!v||typeof v.year!=='number'||!v.variant)return records;
  const vehicle={...v,year:v.year,variant:v.variant};
  const scopes=new Map<string,DiscussionScope>();
  for(const row of records){
    const choices=row.applicability.filter(a=>matchesVehicle(a,vehicle));
    if(choices.length!==1)continue;
    const q={audience:row.audience,recordId:row.id,revision:row.revision,code:row.code,
      associationId:choices[0].id,vehicle:{...vehicle,system:choices[0].system_name}};
    if(matchPublishedDtcDiscussion(records,q))scopes.set(row.id,q);
  }
  if(!scopes.size)return records;
  const write=roles.some(r=>r==='master'||r==='service')?await db.one<{approved:boolean}>(
    "select true as approved from users u join performer_profiles p on p.user_id=u.id where u.id=$1 and u.status='active' and u.deleted_at is null and p.verification='approved' and ('master'=any(u.roles) or 'service'=any(u.roles))",
    [fixture.accountId]):null;
  return records.map(row=>{const scope=scopes.get(row.id);return scope?{...row,discussion:{scope,canSubmit:write?.approved===true}}:row;});
}
export function registerTechBaseDtcRoutes(r:Router,db:Queryable,discussionFixture=false){
  r.get('/api/techbase/dtc',true,(c:AuthedCtx)=>searchTechBaseDtc(db,c.user.roles,c.query,discussionFixture?{accountId:c.user.id}:undefined));
}
