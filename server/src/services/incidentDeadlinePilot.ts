// #335: deadline detection only. The caller must schedule tick through ShutdownWork.
// No independently scheduled timer, provider I/O, retry, or payment mutation.
import { IncidentDeadlineMonitor, type DeadlineCycle } from './incidentDeadlineMonitor.ts';

export type IncidentDeadlinePilotStatus={
  state:'sandbox_pilot'; inFlight:boolean; last:DeadlineCycle|null;
};
type Sweeper={sweepExpired(nowMs:number,limit:number):Promise<number>};
type Policy={sandbox:boolean;driver:string;enabled:boolean};

export function createIncidentDeadlinePilot(policy:Policy,journal:Sweeper,now:()=>number=Date.now){
  // No production activation, even if an operator accidentally copies the flag.
  if(policy.sandbox!==true||policy.driver!=='pg'||policy.enabled!==true)return null;
  const monitor=new IncidentDeadlineMonitor(journal,{intervalMs:30_000,batchSize:100,maxBatches:3,now});
  const status=():IncidentDeadlinePilotStatus=>{
    const snapshot=monitor.snapshot();
    return {state:'sandbox_pilot',inFlight:snapshot.inFlight,last:snapshot.last};
  };
  const tick=async():Promise<DeadlineCycle|null>=>{
    // A slow query does not create an unbounded queue of identical tasks.
    if(monitor.snapshot().inFlight)return null;
    return monitor.runOnce();
  };
  return {status,tick};
}
