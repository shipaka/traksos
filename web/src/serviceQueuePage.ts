export type ServiceQueuePage<T>={items:T[];active:number;history:number;action:number;working:number;completed:number;stages:Record<string,number>;page:number;pageSize:number};
export type QueueView='all'|'active'|'history';
export function queuePath(base:string,view:QueueView,page:number,search:string,extra:Record<string,string>={}):string {
  const params=new URLSearchParams({view,page:String(page),q:search.trim()});
  for(const [key,value] of Object.entries(extra))if(!params.has(key))params.set(key,value);
  return base+'/page?'+params.toString();
}
export function readQueuePage<T>(value:unknown,expected?:{page:number;kind?:'insurance'|'inspection'}):ServiceQueuePage<T>|null {
  if(!value||typeof value!=='object')return null;
  const r=value as ServiceQueuePage<T>;
  const counts=[r.active,r.history,r.action,r.working,r.completed];
  if(!Array.isArray(r.items)||!counts.every(n=>Number.isSafeInteger(n)&&n>=0)||
    r.action+r.working!==r.active||r.completed>r.history||
    !Number.isSafeInteger(r.page)||r.page<1||!Number.isSafeInteger(r.pageSize)||r.pageSize<1||
    r.items.length>r.pageSize||!r.stages||typeof r.stages!=='object'||Array.isArray(r.stages)||
    !Object.values(r.stages).every(n=>Number.isSafeInteger(n)&&n>=0))return null;
  if(expected&&(r.page!==expected.page||r.pageSize!==30))return null;
  const ids=new Set<string>();
  for(const item of r.items){
    if(!item||typeof item!=='object')return null;
    const row=item as {id?:unknown;kind?:unknown};
    if(typeof row.id!=='string'||!row.id||ids.has(row.id)||
      (row.kind!=='insurance'&&row.kind!=='inspection')||(expected?.kind&&row.kind!==expected.kind))return null;
    ids.add(row.id);
  }
  return r;
}
export function readQueueForPath<T>(value:unknown,path:string):ServiceQueuePage<T>|null {
  const [base,query]=path.split('?');
  const params=new URLSearchParams(query);
  const page=Number(params.get('page')??1);
  const kind=base==='/api/insurer/requests/page'?'insurance':base==='/api/insurer/inspections/page'?'inspection':params.get('kind');
  return readQueuePage<T>(value,{page,kind:kind==='insurance'||kind==='inspection'?kind:undefined});
}
export function pageCount(total:number,size:number):number{return Math.max(1,Math.ceil(total/size));}
