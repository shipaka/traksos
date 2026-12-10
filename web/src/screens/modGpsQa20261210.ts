export type RoutePoint={lat:number;lng:number;received_at:string;performer_id:string};
export function validFlaggedId(value:unknown):number|null{
 if(typeof value!=='string'||!/^\d{1,10}$/.test(value))return null;
 const n=Number(value);return Number.isSafeInteger(n)&&n>0&&n<=2147483647?n:null;
}
export function decodeGpsPoints(value:unknown):RoutePoint[]{
 if(!Array.isArray(value)||value.length>1000)throw Error('GPS-история получена не полностью. Повторите загрузку.');
 const points=value.filter((p:any):p is RoutePoint=>p!=null&&typeof p.lat==='number'&&Number.isFinite(p.lat)&&typeof p.lng==='number'&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=85&&Math.abs(p.lng)<=180&&typeof p.performer_id==='string'&&p.performer_id.length>0&&typeof p.received_at==='string'&&Number.isFinite(Date.parse(p.received_at)));
 if(points.length!==value.length)throw Error('GPS-история содержит неподтверждённые записи. Повторите загрузку.');
 return points.sort((a,b)=>Date.parse(a.received_at)-Date.parse(b.received_at));
}
export function moscowGpsTime(value:string):string{
 return new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value))+' МСК';
}
export function flaggedPageCursor(rows:{id:number}[],limit:number):number|null{
 return rows.length>limit?rows[limit-1].id:null;
}
