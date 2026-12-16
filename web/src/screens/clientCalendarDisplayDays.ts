const dayMs=86_400_000;
const moscowParts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
const isoDay=/^\d{4}-\d{2}-\d{2}$/;
function datePart(value:string){
 const t=Date.parse(value+'T00:00:00Z');
 return isoDay.test(value)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value?t:NaN;
}
/** Server instants must be explicit, valid civil timestamps, never browser-local time. */
export function parseCalendarInstant(value:unknown):number{
 if(typeof value!=='string')return NaN;
 const match=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
 return match&&Number.isFinite(datePart(match[1]))?Date.parse(value):NaN;
}
export function moscowCalendarDay(instant:number):string{
 if(!Number.isFinite(instant)||!Number.isFinite(new Date(instant).getTime()))return '';
 const p=moscowParts.formatToParts(new Date(instant));return ['year','month','day'].map(k=>p.find(x=>x.type===k)?.value??'').join('-');
}
export function isCalendarContinuation(item:{kind:string;starts_at:string|null;ends_at:string|null},day:string){
 if(item.kind!=='roadside'||!item.starts_at||!item.ends_at)return false;
 const start=parseCalendarInstant(item.starts_at),end=parseCalendarInstant(item.ends_at),found=moscowCalendarDay(start);
 return Boolean(found&&Number.isFinite(end)&&end>start&&Number.isFinite(datePart(day))&&found<day&&day<=moscowCalendarDay(end-1));
}
export function calendarDisplayDays(item:{kind:string;day:string;starts_at:string|null;ends_at:string|null},from:string,to:string):string[]{
 const first=datePart(from),last=datePart(to),fallback=item.day>=from&&item.day<=to?[item.day]:[];
 if(!Number.isFinite(first)||!Number.isFinite(last)||last<first||last-first>=62*dayMs)return [];
 if(item.kind!=='roadside'||!item.starts_at||!item.ends_at)return fallback;
 const starts=parseCalendarInstant(item.starts_at),ends=parseCalendarInstant(item.ends_at);
 if(!Number.isFinite(starts)||!Number.isFinite(ends)||ends<=starts)return fallback;
 // Intervals are half-open: ending at 00:00 does not consume the next day.
 const lo=Math.max(first,datePart(moscowCalendarDay(starts)));
 const hi=Math.min(last,datePart(moscowCalendarDay(ends-1)));
 const days:string[]=[];
 for(let day=lo;day<=hi;day+=dayMs)days.push(new Date(day).toISOString().slice(0,10));
 return days;
}
