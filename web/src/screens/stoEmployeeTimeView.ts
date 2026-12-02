// P12-11/T9: no storage, timers, transport or authorization in the pure view contract.
export type StoTimeScope={stationId:string;employeeId:string;bookingId:string};
export type StoTimeView=StoTimeScope&{
  revision:number;state:'not_started'|'working'|'paused'|'finished';
  recordedClosedMs:number;activeSinceMs:number|null;startedAtMs:number|null;
  finishedAtMs:number|null;corrections:number;
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const nullable=(x:unknown):x is number|null=>x===null||time(x);
const fields=['stationId','employeeId','bookingId','revision','state','recordedClosedMs',
  'activeSinceMs','startedAtMs','finishedAtMs','corrections'].sort();
export const validStoTimeScope=(s:StoTimeScope)=>[s.stationId,s.employeeId,s.bookingId].every(v=>typeof v==='string'&&uuid.test(v));
export function stoTimeQuery(s:StoTimeScope) {
  if(!validStoTimeScope(s))throw Error('invalid booking scope');
  return new URLSearchParams({stationId:s.stationId,employeeId:s.employeeId,bookingId:s.bookingId}).toString();
}
export function decodeStoTimeView(raw:unknown,scope:StoTimeScope):StoTimeView {
  if(!validStoTimeScope(scope)||!raw||typeof raw!=='object'||Array.isArray(raw)||
      Object.keys(raw).sort().join(',')!==fields.join(','))throw Error('invalid time state');
  const v=raw as StoTimeView;
  if(v.stationId!==scope.stationId||v.employeeId!==scope.employeeId||v.bookingId!==scope.bookingId||
     !Number.isInteger(v.revision)||v.revision<0||v.revision>10000||
     !Number.isInteger(v.corrections)||v.corrections<0||v.corrections>v.revision||
     !time(v.recordedClosedMs)||!nullable(v.activeSinceMs)||!nullable(v.startedAtMs)||!nullable(v.finishedAtMs))
    throw Error('invalid time state');
  if(v.state==='not_started'){
    if(v.startedAtMs!==null||v.activeSinceMs!==null||v.finishedAtMs!==null||v.recordedClosedMs!==0||v.corrections!==0)
      throw Error('inconsistent empty time state');
  }else{
    if(v.startedAtMs===null||v.revision===0)throw Error('missing start');
    // Corrections may revise closed intervals before original start; the
    // canonical domain controls overlap and accepted grant bounds.
    if(v.state==='working'){
      if(v.activeSinceMs===null||v.activeSinceMs<v.startedAtMs||v.finishedAtMs!==null||v.corrections!==0||
          v.recordedClosedMs>v.activeSinceMs-v.startedAtMs)throw Error('invalid active time');
    }else if(v.state==='paused'){
      if(v.activeSinceMs!==null||v.finishedAtMs!==null||v.corrections!==0)throw Error('invalid paused time');
    }else if(v.state==='finished'){
      if(v.activeSinceMs!==null||v.finishedAtMs===null||v.finishedAtMs<v.startedAtMs||
          (v.corrections===0&&v.recordedClosedMs>v.finishedAtMs-v.startedAtMs))throw Error('invalid finished time');
    }else throw Error('unknown time state');
  }
  return {...v};
}
export function formatStoClosedTime(ms:number):string {
  if(!time(ms))throw Error('invalid duration');
  const seconds=Math.floor(ms/1000);
  return [Math.floor(seconds/3600)+' ч',Math.floor(seconds/60)%60+' мин',seconds%60+' сек'].join(' ');
}
export const stoTimeLabels:Record<StoTimeView['state'],string>={
  not_started:'Не начато',working:'В работе',paused:'Пауза',finished:'Завершено',
};
// Local presentation freshness only. Not a permission or a server TTL.
export const STO_TIME_VIEW_MAX_AGE_MS=30000;
export function isStoTimeViewFresh(receivedAt:number,now:number) {
  return Number.isFinite(receivedAt)&&Number.isFinite(now)&&receivedAt>=0&&
    now>=receivedAt&&now-receivedAt<STO_TIME_VIEW_MAX_AGE_MS;
}
