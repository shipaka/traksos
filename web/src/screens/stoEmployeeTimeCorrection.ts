import {isStoTimeViewFresh,validStoTimeScope,type StoTimeScope} from './stoEmployeeTimeView.ts';
import type {StoTimeCommandContext} from './stoEmployeeTimeCommand.ts';

export type StoCorrectionInterval={startMs:number;endMs:number};
export type StoCorrectionBasis=StoTimeScope&{
  revision:number;finishedAtMs:number;recordedClosedMs:number;corrections:number;
  intervals:readonly StoCorrectionInterval[];allowedFromMs:number;
};
export type StoCorrectionSnapshot={value:StoCorrectionBasis;receivedAt:number};
export type StoCorrectionCommand=StoTimeScope&{action:'correct';requestId:string;expectedRevision:number;
  reason:string;intervals:readonly Readonly<StoCorrectionInterval>[]};
const fields=['stationId','employeeId','bookingId','revision','finishedAtMs','recordedClosedMs',
  'corrections','intervals','allowedFromMs'].sort().join(',');
const v4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
function intervals(raw:unknown,from:number,to:number){
  if(!Array.isArray(raw)||raw.length>256)throw Error('invalid intervals');
  let previous=from;
  const result:StoCorrectionInterval[]=[];
  for(const i of raw){
    if(!i||typeof i!=='object'||Object.keys(i).sort().join(',')!=='endMs,startMs'||
      !time(i.startMs)||!time(i.endMs)||i.startMs<previous||i.endMs>to||i.startMs>=i.endMs)
      throw Error('invalid or overlapping interval');
    result.push({startMs:i.startMs,endMs:i.endMs});previous=i.endMs;
  }
  return result;
}
export function decodeStoCorrectionBasis(raw:unknown,scope:StoTimeScope):StoCorrectionBasis{
  if(!validStoTimeScope(scope)||!raw||typeof raw!=='object'||Array.isArray(raw)||
      Object.keys(raw).sort().join(',')!==fields)throw Error('invalid correction basis');
  const v=raw as StoCorrectionBasis;
  if(v.stationId!==scope.stationId||v.employeeId!==scope.employeeId||v.bookingId!==scope.bookingId||
     !Number.isSafeInteger(v.revision)||v.revision<2||v.revision>10000||
     !Number.isSafeInteger(v.corrections)||v.corrections<0||v.corrections>v.revision-2||
     !time(v.finishedAtMs)||!time(v.allowedFromMs)||v.allowedFromMs>v.finishedAtMs||!time(v.recordedClosedMs))
    throw Error('invalid correction basis');
  const clean=intervals(v.intervals,v.allowedFromMs,v.finishedAtMs);
  if(clean.reduce((n,i)=>n+i.endMs-i.startMs,0)!==v.recordedClosedMs)throw Error('inconsistent duration');
  return {...v,intervals:clean};
}
// ISO UTC with explicit Z and milliseconds. Reject normalized invalid dates,
// local timezone guesses and DST ambiguity; never silently round the basis.
export function parseStoCorrectionUtc(raw:string){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw))throw Error('UTC timestamp required');
  const ms=Date.parse(raw);
  if(!time(ms)||new Date(ms).toISOString()!==raw)throw Error('invalid UTC timestamp');
  return ms;
}
export type StoCorrectionDraftRow={start:string;end:string};
export function stoCorrectionDraft(b:StoCorrectionBasis):StoCorrectionDraftRow[]{
  return b.intervals.map(i=>({start:new Date(i.startMs).toISOString(),end:new Date(i.endMs).toISOString()}));
}
export function makeStoCorrectionCommand(c:StoTimeCommandContext,s:StoCorrectionSnapshot,now:number,
  draft:readonly StoCorrectionDraftRow[],reason:string,confirmed:boolean,requestId:string):Readonly<StoCorrectionCommand>{
  if(c.mode!=='owner-correction'||c.actorId===c.employeeId||
      !validStoTimeScope({...c,employeeId:c.actorId})||!c.sessionEpoch||!c.authorityEpoch||
      !isStoTimeViewFresh(s.receivedAt,now)||!v4.test(requestId)||confirmed!==true||
      typeof reason!=='string'||!reason.trim()||reason.length>1000||!Array.isArray(draft)||draft.length>256)
    throw Error('correction unavailable');
  const b=decodeStoCorrectionBasis(s.value,c);
  if(b.revision>=10000)throw Error('revision exhausted');
  const replacement=intervals(draft.map(i=>({startMs:parseStoCorrectionUtc(i.start),endMs:parseStoCorrectionUtc(i.end)})),
    b.allowedFromMs,b.finishedAtMs);
  if(JSON.stringify(replacement)===JSON.stringify(b.intervals))throw Error('no interval change');
  return Object.freeze({stationId:c.stationId,employeeId:c.employeeId,bookingId:c.bookingId,
    action:'correct',requestId,expectedRevision:b.revision,reason:reason.trim(),
    intervals:Object.freeze(replacement.map(i=>Object.freeze(i)))});
}
