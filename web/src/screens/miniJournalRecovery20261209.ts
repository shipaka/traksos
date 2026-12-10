// Keep explicit vehicle scope distinct from an unfiltered history.
export function miniFilterState(filter:string,vehicles:readonly {id:string}[],trailers:readonly {id:string}[],garageConfirmed:boolean):'all'|'confirmed'|'unavailable'|'checking' {
  if(!filter)return 'all';
  if(!garageConfirmed)return 'checking';
  return (filter.startsWith('trailer-')?trailers.some(t=>'trailer-'+t.id===filter):vehicles.some(v=>v.id===filter))?'confirmed':'unavailable';
}
export function mergeMiniPage<T extends {id:string}>(previous:readonly T[],incoming:readonly T[],append:boolean):T[]{
  const rows=append?[...previous]:[];
  const seen=new Set(rows.map(r=>r.id));
  for(const row of incoming)if(!seen.has(row.id)){seen.add(row.id);rows.push(row);}
  return rows;
}
export function miniHistoryStatus(loading:boolean,error:string,loaded:boolean,count:number):'loading'|'error'|'empty'|'ready'|'idle' {
  return loading?'loading':error?'error':!loaded?'idle':count===0?'empty':'ready';
}

export type MiniReportTarget={kind:'diagnostic'|'received',id:string};
export function miniReportTarget(hash:string):MiniReportTarget|null {
 const p=new URLSearchParams(hash.split('?')[1]??''),kind=p.get('kind'),id=p.get('report');
 return (kind==='diagnostic'||kind==='received')&&id&&/^[a-zA-Z0-9_-]{1,100}$/.test(id)?{kind,id}:null;
}
export function miniHistoryHref(filter:string,target?:MiniReportTarget):string {
 const base='#/mini-diagnostic'+(filter?'/'+encodeURIComponent(filter):'');
 return target?base+'?'+new URLSearchParams({kind:target.kind,report:target.id}):base;
}
export function miniRouteLabel(route:string):string {
 return ({TRUCK_PORT:'Диагностический разъём тягача',TRAILER_FRONT:'Передний разъём прицепа',TRAILER_SIDE:'Боковой разъём прицепа',TRAILER_DIRECT:'Прямое подключение к блоку прицепа',TRUCK_UNKNOWN:'Разъём тягача не уточнён',TRAILER_UNKNOWN:'Разъём прицепа не уточнён'} as Record<string,string>)[route]??'Неизвестный способ подключения';
}
export function miniOutcomeLabel(outcome:string):string {
 return ({DECODED:'Разобрано',PARTIAL:'Разобрано частично',REJECTED:'Запись отклонена',UNRECOGNIZED:'Формат не распознан'} as Record<string,string>)[outcome]??'Неизвестный результат';
}
// A refresh restores previously read pages; searching a linked report is bounded
// per action. The next cursor remains available for an explicit continuation.
export function miniPageBudget(previous:number,searching:boolean):number {
 return Math.max(1,Math.min(100,Math.max(previous,searching?5:1)));
}
