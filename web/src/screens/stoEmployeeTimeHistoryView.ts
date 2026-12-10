import {decodeStoTimeView,isStoTimeViewFresh,validStoTimeScope,type StoTimeScope,type StoTimeView} from './stoEmployeeTimeView.ts';
type Interval={startMs:number;endMs:number};
export type StoTimeHistoryEntry={revision:number;actorId:string;recordedAtMs:number;reason:string;
  before:Interval[];after:Interval[];beforeMs:number;afterMs:number};
export type StoTimeHistory=StoTimeScope&{revision:number;corrections:number;entries:StoTimeHistoryEntry[]};
export type StoTimeHistorySnapshot={value:StoTimeHistory;receivedAt:number};
type Summary={value:StoTimeView;receivedAt:number};
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const exact=(x:unknown,keys:string)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys;
const total=(v:readonly Interval[])=>v.reduce((n,i)=>n+i.endMs-i.startMs,0);
function decodeIntervals(raw:unknown,finish:number,max:number):Interval[]{
  if(!Array.isArray(raw)||raw.length>max)throw Error('invalid history intervals');
  let previous=0;
  return raw.map(i=>{
    if(!exact(i,'endMs,startMs')||!time(i.startMs)||!time(i.endMs)||
      i.startMs<previous||i.endMs>finish||i.startMs>=i.endMs)throw Error('invalid history interval');
    previous=i.endMs;return {startMs:i.startMs,endMs:i.endMs};
  });
}
/** The whole response is bound to the exact independently loaded summary.
 * No names, enrichment or guessed reason/intervals from client state. */
export function decodeStoTimeHistory(raw:unknown,scope:StoTimeScope,summary:StoTimeView):StoTimeHistory{
  const s=decodeStoTimeView(summary,scope);
  if(!exact(raw,'bookingId,corrections,employeeId,entries,revision,stationId'))throw Error('invalid history');
  const h=raw as StoTimeHistory;
  if(h.stationId!==scope.stationId||h.employeeId!==scope.employeeId||h.bookingId!==scope.bookingId||
    h.revision!==s.revision||h.corrections!==s.corrections||!Array.isArray(h.entries)||
    h.entries.length!==h.corrections||h.entries.length>100||
    (h.entries.length>0&&(s.state!=='finished'||s.finishedAtMs===null)))throw Error('inconsistent history scope or count');
  let priorRevision=1,priorAt=s.finishedAtMs??0,count=0;
  let previous:Interval[]|null=null;
  const entries=h.entries.map(e=>{
    if(!exact(e,'actorId,after,afterMs,before,beforeMs,reason,recordedAtMs,revision')||
      !Number.isSafeInteger(e.revision)||e.revision<=priorRevision||e.revision>h.revision||
      !validStoTimeScope({...scope,employeeId:e.actorId})||e.actorId===scope.employeeId||
      !time(e.recordedAtMs)||e.recordedAtMs<priorAt||
      typeof e.reason!=='string'||!e.reason.trim()||e.reason.length>1000||
      !time(e.beforeMs)||!time(e.afterMs))throw Error('invalid correction entry');
    const before=decodeIntervals(e.before,s.finishedAtMs!,4096-count);count+=before.length;
    const after=decodeIntervals(e.after,s.finishedAtMs!,Math.min(256,4096-count));count+=after.length;
    if(total(before)!==e.beforeMs||total(after)!==e.afterMs||
      (previous!==null&&JSON.stringify(previous)!==JSON.stringify(before)))throw Error('broken correction chain');
    previous=after;priorRevision=e.revision;priorAt=e.recordedAtMs;
    return {...e,before,after};
  });
  if(entries.length&&entries[entries.length-1].afterMs!==s.recordedClosedMs)throw Error('history total differs from summary');
  return {stationId:scope.stationId,employeeId:scope.employeeId,bookingId:scope.bookingId,revision:h.revision,corrections:h.corrections,entries};
}
export function currentStoTimeHistory(h:StoTimeHistorySnapshot|null,s:Summary|null,scope:StoTimeScope,now:number){
  if(!h||!s||!isStoTimeViewFresh(h.receivedAt,now)||!isStoTimeViewFresh(s.receivedAt,now)||
    h.receivedAt<s.receivedAt)return null;
  try{return decodeStoTimeHistory(h.value,scope,s.value);}catch{return null;}
}
export function formatStoHistoryUtc(ms:number){
  if(!time(ms))throw Error('invalid timestamp');
  return new Date(ms).toISOString();
}
