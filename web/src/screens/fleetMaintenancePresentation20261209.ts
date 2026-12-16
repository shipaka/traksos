import {decodeMaintenanceDates,decodeReminderDays,parseReminderDays,validMaintenanceDate,type MaintenanceDate} from './fleetMaintenanceView.ts';
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function dateLabel(date?:string|null):string{return date?date.split('-').reverse().join('.'):'не указан';}
export function mskToday(at=new Date()):string{
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');
}
/** Wake on the next minute boundary; Moscow midnight is also a minute boundary.
 * Recompute from the current clock each time, so clock adjustments do not
 * leave a long-lived countdown scheduled against a stale timestamp.
 */
export function mskDayRefreshDelay(at:number):number{
  if(!Number.isFinite(at))return 60_000;
  const elapsed=((at%60_000)+60_000)%60_000;
  return 60_000-elapsed;
}
// Count calendar dates, not elapsed local hours; do not infer a legal interval
// or a reminder threshold that the owner has not configured.
export function maintenanceDueLabel(dueOn:unknown,today:unknown):string {
  if(!validMaintenanceDate(dueOn)||!validMaintenanceDate(today))return 'Срок неизвестен.';
  const days=(Date.parse(dueOn+'T00:00:00.000Z')-Date.parse(today+'T00:00:00.000Z'))/86_400_000;
  if(days===0)return 'Срок сегодня (МСК).';
  return days>0?'До срока: '+days+' дн. (МСК).':'Просрочено на '+(-days)+' дн. (МСК).';
}
export function revisionChanged(base:string|null,current:string|null):boolean{return base!==current;}
export function maintenanceReceiptMatches(body:unknown,receipt:unknown,current:MaintenanceDate[]):boolean{
  try{
    if(!object(body)||!object(receipt))return false;
    const [item]=decodeMaintenanceDates({items:[receipt.item]});
    const actual=current.find(r=>r.kind===body.kind);
    return item.kind===body.kind&&item.dueOn===body.dueOn&&actual?.id===item.id&&actual.dueOn===item.dueOn;
  }catch{return false;}
}
export function reminderReceiptMatches(body:unknown,receipt:unknown,current:number[]):boolean{
  try{return object(body)&&JSON.stringify(body.leadDays)===JSON.stringify(decodeReminderDays(receipt))&&JSON.stringify(body.leadDays)===JSON.stringify(current);}catch{return false;}
}
export function reminderPreview(input:string):{days:number[]|null;error:string}{
  try{return {days:parseReminderDays(input),error:''};}catch{
    const parts=input.split(',').map(p=>p.trim());
    const bad=parts.findIndex(p=>!/^\d{1,3}$/.test(p)||Number(p)>366);
    return {days:null,error:parts.length>12?'Не более 12 чисел.':bad>=0?'Интервал №'+(bad+1)+': укажите целое число от 0 до 366.':'Проверьте интервалы.'};
  }
}
