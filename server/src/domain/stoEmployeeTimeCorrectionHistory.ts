import {projectStoEmployeeWorkTime,type StoWorkEvent,type WorkInterval} from './stoEmployeeWorkTime.ts';

type Scope={stationId:string;employeeId:string;bookingId:string};
type Entry={revision:number;actorId:string;recordedAtMs:number;reason:string;
  before:WorkInterval[];after:WorkInterval[];beforeMs:number;afterMs:number};
const copy=(intervals:readonly WorkInterval[])=>intervals.map(i=>({startMs:i.startMs,endMs:i.endMs}));
const sum=(intervals:readonly WorkInterval[])=>intervals.reduce((n,i)=>n+i.endMs-i.startMs,0);
// Provisional response bounds; fail closed rather than silently omit history.
// Count both prior and replacement intervals since they are both disclosed.
export const STO_CORRECTION_HISTORY_MAX_ENTRIES=100;
export const STO_CORRECTION_HISTORY_MAX_INTERVALS=4096;
/** Complete employee stream, already matched to persisted commands by caller.
 * Reuse canonical domain validation; no independently mutable audit store.
 * This pure helper does NOT authorize disclosure. */
export function projectStoCorrectionHistory(scope:Scope,events:readonly StoWorkEvent[]){
  const projected=projectStoEmployeeWorkTime({...scope,events});
  const booking=projected.bookings.find(b=>b.bookingId===scope.bookingId);
  let current:WorkInterval[]=[],active:number|null=null,intervalCount=0;
  const entries:Entry[]=[];
  for(const event of events){
    if(event.bookingId!==scope.bookingId)continue;
    switch(event.action){
      case 'start':case 'resume':active=event.recordedAtMs;break;
      case 'pause':case 'finish':
        if(active!==null&&event.recordedAtMs>active)current.push({startMs:active,endMs:event.recordedAtMs});
        active=null;break;
      case 'correct':{
        intervalCount+=current.length+event.intervals.length;
        if(entries.length>=STO_CORRECTION_HISTORY_MAX_ENTRIES||intervalCount>STO_CORRECTION_HISTORY_MAX_INTERVALS)
          throw Error('sto_time_correction_history_limit');
        const before=copy(current),after=copy(event.intervals);
        entries.push({revision:event.expectedRevision+1,actorId:event.actorId,
          recordedAtMs:event.recordedAtMs,reason:event.reason,before,after,beforeMs:sum(before),afterMs:sum(after)});
        current=copy(after);
        break;
      }
    }
  }
  if(entries.length!==(booking?.corrections??0)||
    JSON.stringify(current)!==JSON.stringify(booking?.intervals??[]))
    throw Error('inconsistent STO correction history');
  return {...scope,revision:projected.revision,corrections:entries.length,entries};
}
