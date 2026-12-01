export const AUDIT_AUDIENCES=['client','performer','insurer','inspection'] as const;
type Audience=typeof AUDIT_AUDIENCES[number];
const statuses=['missing','draft','unstructured','different','matching'] as const;
type Status=typeof statuses[number];
export const AUDIT_STATUS:Record<Status,string>={
  missing:'Редакция отсутствует',draft:'Черновик — нужна проверка',
  unstructured:'Нет однозначного финансового приложения',
  different:'Обнаружено расхождение',matching:'Финансовое приложение совпадает',
};
interface Edition {version:string|null; effectiveAt:string|null; status:Status; changedSections:string[]}
interface AuditRow extends Edition {audience:Audience; asOf:string; consistency:'repeatable_read'|'advisory_non_atomic'; upcoming:Edition|null}
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
function edition(x:unknown):Edition|null{
  if(!obj(x)||!statuses.includes(x.status as Status)||
    !(x.version===null||typeof x.version==='string'&&x.version.length<=100)||
    !(x.effectiveAt===null||date(x.effectiveAt))||
    !Array.isArray(x.changedSections)||x.changedSections.length>20||
    !x.changedSections.every(v=>typeof v==='string'&&v.length<=200)||
    x.coverage!=='generated_economics_annex_only'||
    x.upToDate!==(x.status==='matching')||x.requiresReview!==(x.status!=='matching')||
    (x.status==='missing')!==(x.version===null))return null;
  return {version:x.version as string|null,effectiveAt:x.effectiveAt as string|null,status:x.status as Status,changedSections:x.changedSections as string[]};
}
export function decodeOfferAudit(x:unknown):AuditRow[]|null{
  if(!Array.isArray(x)||x.length!==AUDIT_AUDIENCES.length)return null;
  const rows:AuditRow[]=[];
  for(const item of x){
    if(!obj(item)||!AUDIT_AUDIENCES.includes(item.audience as Audience)||
      rows.some(r=>r.audience===item.audience)||!date(item.asOf)||
      (item.consistency!=='advisory_non_atomic'&&item.consistency!=='repeatable_read'))return null;
    const cur=edition(item);
    const upcoming=item.upcoming===null?null:edition(item.upcoming);
    if(!cur||(item.upcoming!==null&&!upcoming)||
      item.published!==(cur.status!=='missing')||
      (cur.effectiveAt!==null&&Date.parse(cur.effectiveAt)>Date.parse(item.asOf))||
      (upcoming&&(!upcoming.effectiveAt||Date.parse(upcoming.effectiveAt)<=Date.parse(item.asOf))))return null;
    rows.push({...cur,audience:item.audience as Audience,asOf:item.asOf,consistency:item.consistency,upcoming});
  }
  if(rows.some(r=>r.asOf!==rows[0].asOf||r.consistency!==rows[0].consistency))return null;
  return rows;
}
