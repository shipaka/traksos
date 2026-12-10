import {minuteInput,parseIntervals,type ScheduleDay} from './stoWorkerScheduleView.ts';
export function canObserveBay(b:{state:string;observedAt:number|null;observationId:string|null}){
  return b.state!=='conflict'&&(b.observedAt===null||!!b.observationId);
}
export function isObservationState(state:string){return state==='free'||state==='occupied'||state==='unavailable';}
export function assignableBookings<T extends {status:string}>(bookings:readonly T[]){return bookings.filter(b=>b.status!=='ready');}
export function canAssignWorker(w:{kinds:readonly string[]},kind:string){return !!kind&&w.kinds.includes(kind);}
export function validBayLabel(label:string){return label.trim().length>0&&label.length<=120;}
export function isUnchangedShift(day:Pick<ScheduleDay,'state'|'intervals'>,state:string,intervals:readonly {from:string;until:string}[]){
  if(!state||day.state!==state)return false;
  try{
    const parsed=state==='off'?[]:parseIntervals(intervals.map(i=>({fromMinute:minuteInput(i.from,false),untilMinute:minuteInput(i.until,true)})));
    return parsed.length===day.intervals.length&&parsed.every((i,n)=>i.fromMinute===day.intervals[n].fromMinute&&i.untilMinute===day.intervals[n].untilMinute);
  }catch{return false;}
}
