type Status='not_configured'|'unknown'|'scheduled'|'upcoming'|'due'|'overdue';
type Row={key:string;vehicleId:string;vehicleLabel:string;componentId:string;label:string;day:string|null;status:Status;
  timeStatus:Status;kmStatus:Status;remainingKm:number|null;dueAtMs:number|null};
export type ComponentCalendarView={status:'unavailable'}|{status:'available';dated:Row[];attention:Row[];truncated:boolean};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const statuses=['not_configured','scheduled','unknown','upcoming','due','overdue'];
const status=(v:unknown):v is Status=>typeof v==='string'&&statuses.includes(v);
const date=(v:unknown):v is string=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const t=Date.parse(v+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
};
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
function moscowDay(n:number){const p=formatter.formatToParts(new Date(n));const g=(k:string)=>p.find(x=>x.type===k)?.value??'';return g('year').padStart(4,'0')+'-'+g('month')+'-'+g('day');}
function decodeRow(v:unknown,org:string):Row|null{
  if(!obj(v)||typeof v.key!=='string'||v.key.length>250||!uuid(v.vehicleId)||!uuid(v.componentId)||typeof v.vehicleLabel!=='string'||!v.vehicleLabel.trim()||v.vehicleLabel.length>200||
    typeof v.label!=='string'||!v.label.trim()||v.label.length>200||
    (v.day!==null&&!date(v.day))||!status(v.status)||!status(v.timeStatus)||!status(v.kmStatus)||
    (v.remainingKm!==null&&(typeof v.remainingKm!=='number'||!Number.isSafeInteger(v.remainingKm)))||
    (v.dueAtMs!==null&&!ms(v.dueAtMs))||
    (v.dueAtMs===null?v.day!==null:v.day!==moscowDay(v.dueAtMs)))return null;
  try{
    const key=JSON.parse(v.key);
    if(!Array.isArray(key)||key.length!==5||key[0]!==org||key[1]!==v.vehicleId||key[2]!==v.componentId||
      !uuid(key[3])||(key[4]!==null&&!uuid(key[4]))||JSON.stringify(key)!==v.key)return null;
    const expected=key[4]===null?'unknown':statuses[Math.max(statuses.indexOf(v.timeStatus),statuses.indexOf(v.kmStatus))];
    if(v.status!==expected)return null;
  }catch{return null;}
  if(v.kmStatus==='unknown'||v.kmStatus==='not_configured'){if(v.remainingKm!==null)return null;}
  else if(v.remainingKm===null||(v.kmStatus==='overdue'?v.remainingKm>=0:v.kmStatus==='due'?v.remainingKm!==0:v.remainingKm<=0))return null;
  return {key:v.key,vehicleId:v.vehicleId,vehicleLabel:v.vehicleLabel,componentId:v.componentId,label:v.label,day:v.day,status:v.status,
    timeStatus:v.timeStatus,kmStatus:v.kmStatus,remainingKm:v.remainingKm,dueAtMs:v.dueAtMs};
}
export function decodeComponentCalendar(v:unknown,from:string,to:string,organizationId?:string):ComponentCalendarView|null{
  if(!obj(v))return null;
  if(v.status==='unavailable')return v.report===null?{status:'unavailable'}:null;
  if(v.status!=='available'||!obj(v.report))return null;
  const r=v.report;
  if(!uuid(r.organizationId)||(organizationId!==undefined&&r.organizationId!==organizationId)||r.from!==from||r.to!==to||r.timezone!=='Europe/Moscow'||r.advisoryOnly!==true||
    !ms(r.asOfMs)||typeof r.truncated!=='boolean'||!Array.isArray(r.dated)||!Array.isArray(r.attention)||
    r.dated.length>500||r.attention.length>500)return null;
  const seen=new Set<string>(),dated:Row[]=[],attention:Row[]=[];
  for(const [list,target,isDated] of [[r.dated,dated,true],[r.attention,attention,false]] as const){
    for(const raw of list){
      const row=decodeRow(raw,r.organizationId);
      if(!row||seen.has(row.componentId)||(isDated!==(row.day!==null&&row.day>=from&&row.day<=to)))return null;
      if(!isDated&&!['upcoming','due','overdue','unknown'].some(s=>s===row.status||s===row.timeStatus||s===row.kmStatus))return null;
      seen.add(row.componentId);target.push(row);
    }
  }
  return {status:'available',dated,attention,truncated:r.truncated};
}
