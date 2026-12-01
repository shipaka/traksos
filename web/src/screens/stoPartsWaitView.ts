export const reasons={supplier:'Ожидание поставщика',delivery:'Доставка',stock:'Нет в наличии',compatibility:'Уточнение применяемости',customer_decision:'Ожидание решения клиента',other:'Другая причина',unknown:'Причина не уточнена'} as const;
export type Reason=keyof typeof reasons;
export type Side='station'|'customer';
const invalid=():never=>{throw Error('Некорректные данные ожидания');};
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:invalid();
const id=(x:unknown):string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)?x:invalid();
const date=(x:unknown):string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x?x:invalid();
const nullableDate=(x:unknown)=>x===null?null:date(x);
const integer=(x:unknown,min:number):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min?x:invalid();
function details(v:unknown,side:Side){
  if(v===null)return null;
  const x=obj(v);
  if(typeof x.reason!=='string'||!Object.hasOwn(reasons,x.reason))return invalid();
  const forecastAt=nullableDate(x.forecastAt),recordedAt=date(x.recordedAt);
  if(forecastAt&&forecastAt<recordedAt)return invalid();
  if(side==='customer'&&Object.keys(x).some(k=>!['reason','forecastAt','recordedAt'].includes(k)))return invalid();
  return {reason:x.reason as Reason,forecastAt,recordedAt,revision:side==='station'?integer(x.revision,1):null,
    recordedBy:side==='station'?id(x.recordedBy):null};
}
export function decodeWait(v:unknown,bookingId:string,side:Side){
  const x=obj(v);
  if(x.bookingId!==bookingId||x.coverage!=='recorded_only'||typeof x.truncated!=='boolean'||!Array.isArray(x.items)||x.items.length>100)return invalid();
  const observedAt=date(x.observedAt),currentIntervalId=x.currentIntervalId===null?null:id(x.currentIntervalId);
  const state=x.currentState;
  if(state!=='recorded'&&state!=='unknown'&&state!=='not_waiting')return invalid();
  const items=x.items.map(raw=>{
    const i=obj(raw),startedAt=date(i.startedAt),endedAt=nullableDate(i.endedAt),duration=integer(i.observedDurationMs,0);
    if(startedAt>observedAt||(endedAt!==null&&(endedAt<startedAt||endedAt>observedAt))||
      duration!==Date.parse(endedAt??observedAt)-Date.parse(startedAt)||
      (endedAt===null?i.exitStatus!==null:typeof i.exitStatus!=='string'||!i.exitStatus))return invalid();
    const d=details(i.details,side);
    if(d&&(d.recordedAt<startedAt||d.recordedAt>(endedAt??observedAt)))return invalid();
    return {id:id(i.id),startedAt,endedAt,duration,details:d};
  });
  const open=items.filter(i=>i.endedAt===null);
  if(new Set(items.map(i=>i.id)).size!==items.length||items.some((i,n)=>n>0&&i.startedAt>items[n-1].startedAt)||
     (state==='recorded'?(open.length!==1||open[0].id!==currentIntervalId):(open.length!==0||currentIntervalId!==null)))return invalid();
  return {observedAt,currentIntervalId,state,items,truncated:x.truncated};
}
export type WaitView=ReturnType<typeof decodeWait>;
// Moscow wall time is explicit, never the phone's local zone.
export function forecastIso(value:string):string|null{
  if(!value)return null;
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return invalid();
  const ms=Date.parse(value+':00+03:00');
  if(!Number.isFinite(ms)||new Date(ms+10800000).toISOString().slice(0,16)!==value)return invalid();
  return new Date(ms).toISOString();
}
