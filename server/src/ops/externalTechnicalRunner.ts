// #336: opt-in external observer loop; no dependency on the app or PostgreSQL.
// The caller supplies one configured target/store and a real HTTPS probe.
// An independent supervisor must detect this process's absence; this module
// cannot send a heartbeat or notify anyone when its own machine is down.
import type { ExternalTechnicalStateStore } from './externalTechnicalState.ts';
import type { ExternalObservation, ExternalPolicy } from './externalTechnicalProbe.ts';

type Store = Pick<ExternalTechnicalStateStore,'snapshot'|'observe'>;
type CycleState = 'recorded'|'busy'|'state_unavailable'|'probe_failed'|'invalid_observation'|'schedule_failed';
export interface ExternalRunnerOptions {
  intervalMs:number;
  maxObservationAgeMs:number;
  policy:ExternalPolicy;
}
// The scheduler must defer execution; default uses a completion-relative timeout.
export type ExternalSchedule=(callback:()=>void,delayMs:number)=>()=>void;
const scheduleDefault:ExternalSchedule=(callback,delayMs)=>{
  const timer=setTimeout(callback,delayMs);
  return ()=>clearTimeout(timer);
};
const validMs=(v:number)=>Number.isSafeInteger(v)&&v>=0;

export class ExternalTechnicalRunner {
  private running=false;
  private generation=0;
  private cancel:(()=>void)|null=null;
  private active:Promise<CycleState>|null=null;
  private lastCycle:CycleState|null=null;
  private readonly options:ExternalRunnerOptions;

  constructor(private readonly store:Store,private readonly probe:()=>Promise<ExternalObservation>,
    options:ExternalRunnerOptions,private readonly now:()=>number=Date.now,
    private readonly schedule:ExternalSchedule=scheduleDefault){
    if(!validMs(options.intervalMs)||options.intervalMs<1||options.intervalMs>2147483647||
       !validMs(options.maxObservationAgeMs)||options.maxObservationAgeMs<1||
       ![options.policy.failureCount,options.policy.recoveryCount,options.policy.maxGapMs].every(v=>validMs(v)&&v>0))
      throw new RangeError('invalid external runner policy');
    this.options={...options,policy:{...options.policy}};
  }

  private async cycle():Promise<CycleState>{
    let previous:Awaited<ReturnType<Store['snapshot']>>;
    try{previous=await this.store.snapshot();}catch{return 'state_unavailable';}
    let observation:ExternalObservation;
    try{observation=await this.probe();}catch{return 'probe_failed';}
    const now=this.now(),at=observation.atMs;
    if(!validMs(now)||!validMs(at)||at>now||now-at>this.options.maxObservationAgeMs||
       (previous.state.lastAtMs!==null&&at<=previous.state.lastAtMs))
      return 'invalid_observation';
    try{
      const saved=await this.store.observe(observation,this.options.policy);
      if(saved.state.lastAtMs!==at||saved.lastObservation?.web!==observation.web||
         saved.lastObservation?.api!==observation.api||saved.lastObservation?.database!==observation.database)
        return 'invalid_observation';
      return 'recorded';
    }catch{return 'state_unavailable';}
  }

  runOnce():Promise<CycleState>{
    if(this.active)return Promise.resolve('busy');
    const task=Promise.resolve().then(()=>this.cycle()).catch(()=>'probe_failed' as const)
      .then(result=>{this.lastCycle=result;return result;})
      .finally(()=>{this.active=null;});
    this.active=task;
    return task;
  }
  private arm(generation:number,delayMs:number){
    if(!this.running||generation!==this.generation)return;
    try{
      this.cancel=this.schedule(()=>{
        if(!this.running||generation!==this.generation)return;
        this.cancel=null;
        const task=this.active??this.runOnce();
        void task.then(()=>this.arm(generation,this.options.intervalMs));
      },delayMs);
    }catch{
      this.running=false;
      this.lastCycle='schedule_failed';
    }
  }
  start():boolean{
    if(this.running||this.active)return false;
    this.running=true;
    this.arm(++this.generation,0);
    return this.running;
  }
  async stop():Promise<void>{
    this.running=false;
    this.generation++;
    const cancel=this.cancel;this.cancel=null;
    try{cancel?.();}finally{await this.active;}
  }

  async status(){
    const base={running:this.running,inFlight:this.active!==null,lastCycle:this.lastCycle};
    try{
      const s=await this.store.snapshot();
      const now=this.now(),at=s.state.lastAtMs;
      const freshness=!validMs(now)||at===null||at>now?'unknown':
        now-at>this.options.maxObservationAgeMs?'stale':'fresh';
      return {...base,freshness,lastObservedAtMs:at,lastKnownAlarm:at===null?null:s.state.active};
    }catch{return {...base,freshness:'unknown' as const,lastObservedAtMs:null,lastKnownAlarm:null};}
  }
}
