import type {ResourceView} from './stoResourceWorkspaceView.ts';
const dayMs=86400000,hourMs=3600000,offset=10800000;
export function calendarDays(asOf:string):string[]{
  const n=Date.parse(asOf);
  if(!Number.isFinite(n))throw Error('invalid snapshot date');
  const first=Math.floor((n+offset)/dayMs)*dayMs;
  // Include local calendar days touched by the 31-day planning horizon.
  return Array.from({length:32},(_,i)=>new Date(first+i*dayMs).toISOString().slice(0,10));
}
export function localInput(iso:string){
  const n=Date.parse(iso);
  if(!Number.isFinite(n))throw Error('invalid interval');
  return new Date(n+offset).toISOString().slice(0,16);
}
export function dayLoad(view:ResourceView,day:string){
  if(!calendarDays(view.asOf).includes(day))throw Error('invalid calendar day');
  const start=Date.parse(day+'T00:00:00+03:00'),snapshot=Date.parse(view.asOf);
  return Array.from({length:24},(_,hour)=>{
    const from=start+hour*hourMs,until=from+hourMs;
    const overlap=(p:{from:string;until:string})=>Date.parse(p.from)<until&&Date.parse(p.until)>Math.max(from,snapshot);
    const observed=until>snapshot;
    const bays=observed?view.plans.filter(overlap):[];
    const workers=observed?view.assignments.filter(overlap):[];
    // Counts represent distinct planned resources touching the hour, NOT
    // peak concurrent demand, actual utilization or available capacity.
    return {hour,coverage:!observed?'past_not_loaded' as const:from<snapshot?'remaining_hour' as const:'recorded_plans' as const,
      bayCount:new Set(bays.map(b=>b.bayId)).size,workerCount:new Set(workers.flatMap(w=>w.workerId?[w.workerId]:[])).size,
      unknownWorkerAssignments:workers.filter(w=>w.workerId===null).length};
  });
}
