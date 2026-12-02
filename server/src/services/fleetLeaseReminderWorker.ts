import {performance} from 'node:perf_hooks';
import type {Db} from '../db/index.ts';
import {createFleetLeaseReminderGrantBinding,type LeaseReminderGrantEvidenceSource} from './fleetLeaseReminderGrantBinding.ts';
import {createFleetLeaseReminderQueue,type LeaseReminderQueueRun} from './fleetLeaseReminderQueue.ts';
import type {LeasePreferenceOrganizationBoundary} from './fleetLeasePreferenceOwnerAuthority.ts';

type Queue=Pick<ReturnType<typeof createFleetLeaseReminderQueue>,'admit'|'runOne'>;
export type LeaseReminderTick={
  status:'complete'|'partial'|'disabled'|'unavailable';
  admitted:number;examined:number;done:number;deferred:number;exhausted:number;lost:number;
  unavailable:number;stored:number;
};
type Policy={intervalMs:number;failureDelayMs:number;maxTickMs:number;admissionLimit:number;maxJobs:number};
type Clock={now:()=>number;schedule:(fn:()=>void,delayMs:number)=>()=>void};
const timerClock:Clock={now:()=>performance.now(),schedule(fn,ms){
  const timer=setTimeout(fn,ms);timer.unref();return ()=>clearTimeout(timer);
}};
const int=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const empty=():LeaseReminderTick=>({status:'complete',admitted:0,examined:0,done:0,deferred:0,
  exhausted:0,lost:0,unavailable:0,stored:0});
function gate(check:()=>boolean){try{return check()===true;}catch{return false;}}
function validPolicy(p:Policy){
  return !!p&&int(p.intervalMs,1000,3600000)&&int(p.failureDelayMs,p.intervalMs,3600000)&&
    int(p.maxTickMs,1000,300000)&&int(p.admissionLimit,1,1000)&&int(p.maxJobs,1,100);
}
function copyPolicy(p:Policy):Policy{
  if(!validPolicy(p))throw Error('lease reminder worker policy');
  return {...p};
}
/** A single process-local scheduler. Distributed exclusivity remains AC's
 * database claim fence. No timer or query until explicit start(). Stop closes
 * the shared delivery gate immediately, then permits the pending tick to drain.
 * Never abandon an in-flight promise to start a second tick.
 */
export function createLeaseReminderWorkerLoop(build:(allowed:()=>boolean)=>Queue,allow:()=>boolean,
  policy:Policy,clock:Clock=timerClock){
  const p=copyPolicy(policy);
  if(typeof build!=='function'||typeof allow!=='function'||typeof clock?.now!=='function'||
    typeof clock?.schedule!=='function')throw Error('lease reminder worker dependencies');
  let running=false,busy=false,epoch=0,deadline=0,startedAt=0;
  let cancel:(()=>void)|null=null,inFlight:Promise<void>|null=null,last:LeaseReminderTick|null=null;
  const allowed=()=>{
    if(!running||!busy||!gate(allow))return false;
    try{const t=clock.now();return Number.isFinite(t)&&t>=startedAt&&t<deadline;}catch{return false;}
  };
  const queue=build(allowed);
  if(typeof queue?.admit!=='function'||typeof queue?.runOne!=='function')throw Error('lease reminder worker queue');
  function stop(){
    running=false;++epoch;deadline=0;
    const c=cancel;cancel=null;if(c)c();
    return inFlight??Promise.resolve();
  }
  async function process():Promise<LeaseReminderTick>{
    const out=empty();
    try{
      if(!allowed()){out.status='disabled';return out;}
      const n=await queue.admit(p.admissionLimit);
      if(!int(n,0,p.admissionLimit)){out.status='unavailable';++out.unavailable;return out;}
      out.admitted=n;
      for(let i=0;i<p.maxJobs;i++){
        if(!allowed()){out.status='partial';break;}
        const r:LeaseReminderQueueRun=await queue.runOne();
        if(r.status==='idle')return out;
        if(r.status==='disabled'){out.status='partial';return out;}
        ++out.examined;
        if(r.batch&&int(r.batch.stored,0,100))out.stored+=r.batch.stored;
        if(r.status==='done'||r.status==='deferred'||r.status==='exhausted'||r.status==='lost'){
          ++out[r.status];
          if(r.status!=='done')out.status='partial';
          if(r.status==='lost')return out;
        }else{++out.unavailable;out.status='unavailable';return out;}
      }
      // A limit is a bounded pass, never proof that the queue is empty.
      out.status='partial';return out;
    }catch{++out.unavailable;out.status='unavailable';return out;}
  }
  function arm(delay:number,e:number){
    if(!running||e!==epoch)return;
    try{
      cancel=clock.schedule(()=>{
        if(e!==epoch||!running||busy)return;
        cancel=null;
        if(!gate(allow)){void stop();return;}
        busy=true;
        try{
          startedAt=clock.now();deadline=startedAt+p.maxTickMs;
          if(!Number.isFinite(startedAt)||!Number.isFinite(deadline))throw Error('worker clock');
        }catch{busy=false;void stop();return;}
        inFlight=process().then(out=>{
          last={...out};
          if(!gate(allow)){void stop();return;}
        }).finally(()=>{
          busy=false;deadline=0;inFlight=null;
          if(running&&e===epoch)arm(last?.unavailable||last?.lost||last?.exhausted?p.failureDelayMs:p.intervalMs,e);
        });
      },delay);
    }catch{running=false;cancel=null;++epoch;}
  }
  return {
    start(){
      if(running||busy||inFlight||!gate(allow))return false;
      running=true;const e=++epoch;arm(0,e);return running;
    },
    stop,
    status(){return {running,busy,last:last?{...last}:null};}
  };
}

export type LeaseReminderWorkerOptions=Policy&{
  enabled?:boolean;allowProduction:()=>boolean;allowWorker:()=>boolean;
  leaseSeconds:number;retrySeconds:number;batchLimit:number;
  boundary:Pick<LeasePreferenceOrganizationBoundary,'lockOrganization'|'membership'>;
  evidence:LeaseReminderGrantEvidenceSource;
};
/** Host-owned optional module. No startup hook, implicit enablement or fake
 * evidence provider. Stop/drain before host DB teardown. */
export function createFleetLeaseReminderWorker(db:Db,options?:LeaseReminderWorkerOptions){
  if(options?.enabled!==true)return null;
  if(db.driver!=='pg'||typeof options.allowProduction!=='function'||typeof options.allowWorker!=='function')
    throw Error('lease reminder worker configuration');
  const production=options.allowProduction,worker=options.allowWorker;
  const allow=()=>gate(production)&&gate(worker);
  return createLeaseReminderWorkerLoop(allowed=>{
    const binding=createFleetLeaseReminderGrantBinding(options.boundary,options.evidence,allowed);
    return createFleetLeaseReminderQueue(db,binding,allowed,{
      leaseSeconds:options.leaseSeconds,retrySeconds:options.retrySeconds,batchLimit:options.batchLimit});
  },allow,options);
}
