export type Status='awaiting_owner'|'owner_allowed'|'rejected';
export type Filter='all'|Status;
export type Vehicle={id:string;brand:string;model:string|null;plate?:string|null};
export type Item={id:string;vehicle_id:string;brand:string;model:string|null;service:string;starts_at:string;ends_at:string;version:number;status:Status;submitted_by_me:boolean;requested_start_passed:boolean};
export type Page={kind:'planned_intents';page:number;pageSize:number;hasMore:boolean;items:Item[]};
export type Receipt={kind:'planned_intent';id:string;status:Status;version:number};
export const labels:Record<Status,string>={awaiting_owner:'Ожидает решения владельца',owner_allowed:'Разрешено планирование — не бронь',rejected:'Отклонено владельцем'};
export const supported=['electric','diag','air','autonomy','tyre','hydraulics','tow'];
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const nonempty=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0;
const nullableText=(x:unknown)=>x===null||typeof x==='string';
const status=(x:unknown):x is Status=>typeof x==='string'&&Object.prototype.hasOwnProperty.call(labels,x);
const version=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=1;
const instant=(x:unknown)=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===(x.length===20?x.slice(0,-1)+'.000Z':x);
export function utc(value:string){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null;
  const n=Date.parse(value+':00+03:00');
  return Number.isFinite(n)&&new Date(n+10800000).toISOString().slice(0,16)===value?new Date(n).toISOString():null;
}
export function checkReceipt(value:unknown):Receipt{
  if(!record(value)||value.kind!=='planned_intent'||!nonempty(value.id)||!version(value.version)||!status(value.status))
    throw Error('Ответ не подтверждён. Повторите тот же запрос.');
  return value as Receipt;
}
export function checkDecision(value:unknown,expected:{id:string;version:number;allow:boolean}):Receipt{
  const result=checkReceipt(value);
  if(result.id!==expected.id||result.status!==(expected.allow?'owner_allowed':'rejected')||result.version!==expected.version+1)
    throw Error('Решение не подтверждено. Повторите то же решение.');
  return result;
}
export function checkPage(value:unknown,page:number,filter:Filter):Page{
  const fail=()=>{throw Error('Не удалось проверить список плановых обращений');};
  if(!record(value)||value.kind!=='planned_intents'||value.page!==page||value.pageSize!==30||typeof value.hasMore!=='boolean'||!Array.isArray(value.items)||value.items.length>30||(value.hasMore&&value.items.length!==30))return fail();
  const ids=new Set<string>();
  for(const x of value.items){
    if(!record(x)||!nonempty(x.id)||ids.has(x.id)||!nonempty(x.vehicle_id)||typeof x.brand!=='string'||!nullableText(x.model)||typeof x.service!=='string'||!supported.includes(x.service)||!status(x.status)||(filter!=='all'&&x.status!==filter)||!version(x.version)||!instant(x.starts_at)||!instant(x.ends_at)||Date.parse(x.ends_at as string)<=Date.parse(x.starts_at as string)||typeof x.submitted_by_me!=='boolean'||typeof x.requested_start_passed!=='boolean')return fail();
    ids.add(x.id);
  }
  return value as Page;
}
export function checkVehicles(value:unknown):Vehicle[]{
  if(!Array.isArray(value))throw Error('Не удалось проверить машины');
  const ids=new Set<string>();
  for(const x of value){
    if(!record(x)||!nonempty(x.id)||ids.has(x.id)||typeof x.brand!=='string'||!nullableText(x.model)||(x.plate!==undefined&&!nullableText(x.plate)))throw Error('Не удалось проверить машины');
    ids.add(x.id);
  }
  return value as Vehicle[];
}
