export function archiveTab(hash:string):'now'|'my'|'hist'|'black' {
  const tab=new URLSearchParams(hash.split('?')[1]??'').get('tab');
  return tab==='hist'||tab==='my'||tab==='black'?tab:'now';
}
export function archiveEnd(x:any):number {
  const date=x.completed_at??x.cancelled_at??x.closedAt??x.lastChangedAt??x.created_at??x.createdAt;
  const n=Date.parse(date??'');return Number.isFinite(n)?n:0;
}
export function archiveMatches(x:any,search:string,state:string):boolean{
  const term=search.trim().replace(/^№\s*/,'').toLocaleLowerCase('ru-RU');
  if(state==='completed'&&!['completed','closed'].includes(x.status))return false;
  if(state==='cancelled'&&x.status!=='cancelled')return false;
  if(state==='other'&&['completed','closed','cancelled'].includes(x.status))return false;
  return !term||[x.number,x.brand,x.v_brand,x.v_model,x.v_plate,x.vehicle?.brand,x.vehicle?.model,x.vehicle?.plate,x.created_at,x.createdAt,x.completed_at,x.cancelled_at,x.closedAt,x.lastChangedAt].filter(Boolean).join(' ').toLocaleLowerCase('ru-RU').includes(term);
}
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
export function moscowCivilDay(value:string):string{
  const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';
  const parts=fmt.formatToParts(d);return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value??'').join('-');
}
export function calendarDisplayDays(item:{kind:string;day:string;starts_at:string|null;ends_at:string|null},from:string,to:string):string[]{
  if(item.kind!=='roadside'||!item.starts_at||!item.ends_at)return [item.day];
  const start=moscowCivilDay(item.starts_at),endInstant=Date.parse(item.ends_at);
  if(!start||!Number.isFinite(endInstant)||endInstant<=Date.parse(item.starts_at))return [item.day];
  const end=moscowCivilDay(new Date(endInstant-1).toISOString());
  const first=start<from?from:start,last=end>to?to:end;
  const out:string[]=[];
  for(let day=first;day<=last&&out.length<62;day=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10))out.push(day);
  return out.length?out:[item.day];
}
