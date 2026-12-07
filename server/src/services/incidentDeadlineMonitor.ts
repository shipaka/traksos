// #335: explicit-lifecycle, bounded deadline monitor. No external actions,
// payment retries, automatic activation, or raw exception text.
type Sweeper = {sweepExpired(nowMs:number,limit:number):Promise<number>};
export type DeadlineCycle = {
  state:'short_batch'|'batch_budget'|'failed';
  processed:number; completedBatches:number; observedAtMs:number|null;
};
export type DeadlineMonitorOptions = {
  intervalMs:number; batchSize:number; maxBatches:number; now?:()=>number;
};

export class IncidentDeadlineMonitor {
  private timer:ReturnType<typeof setTimeout>|undefined;
  private active:Promise<DeadlineCycle>|undefined;
  private running=false;
  private stopping=false;
  private generation=0;
  private last:DeadlineCycle|null=null;
  private readonly now:()=>number;
  private readonly intervalMs:number;
  private readonly batchSize:number;
  private readonly maxBatches:number;

  constructor(private readonly journal:Sweeper,options:DeadlineMonitorOptions) {
    const {intervalMs,batchSize,maxBatches}=options;
    if (!Number.isInteger(intervalMs)||intervalMs<1000||intervalMs>86400000 ||
        !Number.isInteger(batchSize)||batchSize<1||batchSize>500 ||
        !Number.isInteger(maxBatches)||maxBatches<1||maxBatches>20)
      throw new Error('incident_monitor_invalid_options');
    this.intervalMs=intervalMs; this.batchSize=batchSize; this.maxBatches=maxBatches;
    this.now=options.now??Date.now;
  }

  snapshot() {
    return {running:this.running, inFlight:!!this.active,
      last:this.last ? {...this.last}:null};
  }

  // A short batch is NOT proof of empty backlog: SKIP LOCKED may hide rows.
  // Each successful batch commits independently; report only acknowledged counts.
  private async cycle():Promise<DeadlineCycle> {
    let processed=0, completedBatches=0, observedAtMs:number|null=null;
    try {
      const now=this.now();
      if (!Number.isSafeInteger(now)||now<0||now>253402300799999)
        throw new Error('incident_monitor_invalid_clock');
      observedAtMs=now;
      for (let i=0;i<this.maxBatches;i++) {
        const count=await this.journal.sweepExpired(now,this.batchSize);
        if (!Number.isInteger(count)||count<0||count>this.batchSize)
          throw new Error('incident_monitor_invalid_count');
        processed+=count; completedBatches++;
        if (count<this.batchSize) return {state:'short_batch',processed,completedBatches,observedAtMs};
      }
      return {state:'batch_budget',processed,completedBatches,observedAtMs};
    } catch {
      return {state:'failed',processed,completedBatches,observedAtMs};
    }
  }

  // Concurrent callers share the same actual cycle; never overlap work locally.
  runOnce():Promise<DeadlineCycle> {
    if (this.active) return this.active.then(result=>({...result}));
    if (this.stopping) return Promise.reject(new Error('incident_monitor_stopping'));
    const work=Promise.resolve().then(()=>this.cycle()).then(result=>{
      this.last={...result}; return result;
    });
    this.active=work;
    void work.then(()=>{if(this.active===work)this.active=undefined;},
      ()=>{if(this.active===work)this.active=undefined;});
    return work.then(result=>({...result}));
  }

  start():boolean {
    if (this.running||this.stopping) return false;
    this.running=true;
    const generation=++this.generation;
    const launch=()=>{
      if(!this.running||generation!==this.generation)return;
      void this.runOnce().then(()=>{
        if(!this.running||generation!==this.generation)return;
        this.timer=setTimeout(()=>{this.timer=undefined; launch();},this.intervalMs);
        this.timer.unref();
      });
    };
    launch();
    return true;
  }

  // No new timer after stop, but wait for real in-flight work. A hung database
  // needs the coordinated service shutdown/deadline policy (#337), not a fake
  // Promise.race that releases the single-flight guard while work continues.
  async stop():Promise<void> {
    this.stopping=true; this.running=false; ++this.generation;
    if(this.timer!==undefined){clearTimeout(this.timer);this.timer=undefined;}
    try { await this.active; } finally { this.stopping=false; }
  }
}
