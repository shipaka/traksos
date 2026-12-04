export type ServiceQueuePage<T>={items:T[];active:number;history:number;action:number;working:number;completed:number;stages:Record<string,number>;page:number;pageSize:number};
export type QueueView='all'|'active'|'history';
export function queuePath(base:string,view:QueueView,page:number,search:string,extra:Record<string,string>={}):string {
  const params=new URLSearchParams({view,page:String(page),q:search.trim(),...extra});
  return base+'/page?'+params.toString();
}
export function readQueuePage<T>(value:unknown):ServiceQueuePage<T>|null {
  if(!value||typeof value!=='object')return null;
  const r=value as ServiceQueuePage<T>;
  const counts=[r.active,r.history,r.action,r.working,r.completed];
  if(!Array.isArray(r.items)||!counts.every(n=>Number.isSafeInteger(n)&&n>=0)||
    r.action+r.working!==r.active||r.completed>r.history||
    !Number.isSafeInteger(r.page)||r.page<1||!Number.isSafeInteger(r.pageSize)||r.pageSize<1||
    r.items.length>r.pageSize||!r.stages||typeof r.stages!=='object'||Array.isArray(r.stages)||
    !Object.values(r.stages).every(n=>Number.isSafeInteger(n)&&n>=0))return null;
  return r;
}
export function pageCount(total:number,size:number):number{return Math.max(1,Math.ceil(total/size));}
