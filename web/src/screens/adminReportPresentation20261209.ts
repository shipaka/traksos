export function reportMsk(value:string):string{const n=Date.parse(value);return Number.isFinite(n)?new Date(n).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'время не подтверждено';}
export function reportStatus(status:string):string{return status==='resolved'?'Решено':status==='queued'?'В очереди':status==='open'?'Открыто':'Статус обработки не уточнён';}
const normalizedReportNumber=(query:string):string=>query.trim().replace(/^№\s*/u,'').toLowerCase();
export function reportMatches(id:string,query:string):boolean{return id.toLowerCase().includes(normalizedReportNumber(query));}
export function exactReportNumber(query:string):string|null {
  const id=normalizedReportNumber(query);
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)?id:null;
}
export function validDeveloperReportResults<T extends {id:string}>(data:unknown,id:string|null):data is T[]{
  return Array.isArray(data)&&data.length<=(id?1:100)&&data.every(row=>
    !!row&&typeof row==='object'&&typeof row.id==='string'&&(!id||row.id===id));
}
export function reportDeliveryHint(r:{delivery_configured:boolean;delivery_sent_at:string|null;status:string;delivery_attempts:number;delivery_next_at:string;delivery_last_error:string|null}):string{
  if(!r.delivery_configured||r.delivery_sent_at||r.status==='resolved'||r.delivery_attempts<=0)return '';
  return (r.delivery_last_error?' · предыдущая доставка не удалась':'')+(Number.isFinite(Date.parse(r.delivery_next_at))?' · следующая попытка: '+reportMsk(r.delivery_next_at):'');
}
const nat=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export function liveCountLabel(rows:{active_total?:unknown}[]):string{
  if(!rows.length)return '0';
  const total=rows[0].active_total;
  return nat(total)&&total>=rows.length&&rows.every(r=>r.active_total===total)?rows.length+' из '+total:rows.length+' (всего не подтверждено)';
}
const zones:Record<string,string>={spb:'Санкт-Петербург',kad30:'До 30 км за КАД',gat:'Гатчина',tos:'Тосно',vyb:'Выборг',lug:'Луга',kir:'Кириши',ust:'Усть-Луга'};
export function zoneDemandLabel(code:unknown):string{return typeof code==='string'&&code.trim()?zones[code]??'Зона '+code:'Зона не указана';}
type Zone={zone_id:unknown;created:number;no_performer:number};
export function sortZoneDemand(rows:Zone[]):Zone[]{return [...rows].sort((a,b)=>b.no_performer-a.no_performer||b.created-a.created);}
export function validIncidentCounts(x:any):boolean{return !!x&&nat(x.total)&&nat(x.multistage)&&nat(x.stages)&&x.multistage<=x.total&&x.stages>=x.total;}
