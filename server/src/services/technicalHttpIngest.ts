// #336: opt-in single-writer persistence of non-overlapping closed HTTP buckets.
// This is not a request-path operation. A reporting timeout does not cancel SQL.
import type { TechnicalHttpMetrics, ClosedHttpBatch } from './technicalHttpMetrics.ts';
import type { TechnicalHttpHistory } from './technicalHttpHistory.ts';

type Source=Pick<TechnicalHttpMetrics,'closedBuckets'>;
type Store=Pick<TechnicalHttpHistory,'record'>;
export type HttpIngestResult={state:'saved'|'idle'|'busy'|'timeout'|'unavailable'|'clock_unavailable';
  epochId:string|null;nextConfirmedIndex:number|null;missingIntervals:number;epochChanged:boolean};
export interface HttpIngestPolicy { intervalMs:number; reportingTimeoutMs:number }
const positiveTimer=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;
export class TechnicalHttpIngest {
  private active:Promise<HttpIngestResult>|null=null;
  private pending:ClosedHttpBatch|null=null;
  private cursor:{epochId:string;next:number}|null=null;
  private running=false;
  private generation=0;
  private timer:ReturnType<typeof setTimeout>|null=null;
  private lastResult:HttpIngestResult|null=null;
  private readonly policy:HttpIngestPolicy;
  constructor(private readonly source:Source,private readonly store:Store,policy:HttpIngestPolicy){
    if(!positiveTimer(policy.intervalMs)||!positiveTimer(policy.reportingTimeoutMs))
      throw new RangeError('invalid HTTP ingest timing');
    this.policy={...policy};
  }
  private result(state:HttpIngestResult['state'],missingIntervals=0,epochChanged=false):HttpIngestResult{
    return {state,epochId:this.cursor?.epochId??null,nextConfirmedIndex:this.cursor?.next??null,missingIntervals,epochChanged};
  }
  status(){return {running:this.running,inFlight:this.active!==null,pending:this.pending!==null,
    lastResult:this.lastResult?{...this.lastResult}:null};}
  private async save():Promise<HttpIngestResult>{
    try{
      if(!this.pending){
        const b=this.source.closedBuckets();
        if(!b)return this.result('clock_unavailable');
        const same=this.cursor?.epochId===b.epochId;
        const next=same?this.cursor!.next:b.firstRetainedIndex;
        const start=Math.max(next,b.firstRetainedIndex);
        if(start>=b.nextIndex)return this.result('idle');
        this.pending=structuredClone({...b,firstRetainedIndex:start,buckets:b.buckets.filter(r=>r.index>=start)});
      }
      const batch=this.pending;
      const epochChanged=this.cursor!==null&&this.cursor.epochId!==batch.epochId;
      const missingIntervals=this.cursor?.epochId===batch.epochId?
        Math.max(0,batch.firstRetainedIndex-this.cursor.next):0;
      const ack=await this.store.record(structuredClone(batch));
      if(!Number.isSafeInteger(ack.inserted)||!Number.isSafeInteger(ack.duplicates)||
         ack.inserted<0||ack.duplicates<0||ack.inserted+ack.duplicates!==batch.buckets.length)
        return this.result('unavailable');
      this.cursor={epochId:batch.epochId,next:batch.nextIndex};
      this.pending=null;
      return this.result('saved',missingIntervals,epochChanged);
    }catch{return this.result('unavailable');}
  }
  async runOnce():Promise<HttpIngestResult>{
    if(this.active)return this.result('busy');
    const work=Promise.resolve().then(()=>this.save()).then(result=>{
      this.lastResult=result;return {...result};
    }).finally(()=>{this.active=null;});
    this.active=work;
    let timeout:ReturnType<typeof setTimeout>|undefined;
    try{
      return await Promise.race([work,new Promise<HttpIngestResult>(resolve=>{
        timeout=setTimeout(()=>resolve(this.result('timeout')),this.policy.reportingTimeoutMs);
      })]);
    }finally{if(timeout!==undefined)clearTimeout(timeout);}
  }
  private schedule(generation:number,delay:number){
    if(!this.running||generation!==this.generation)return;
    this.timer=setTimeout(async()=>{
      this.timer=null;
      if(!this.running||generation!==this.generation)return;
      await this.runOnce();
      // Do not schedule another write until actual SQL settles, even on timeout.
      await this.active;
      this.schedule(generation,this.policy.intervalMs);
    },delay);
  }
  start():boolean{
    if(this.running||this.active)return false;
    this.running=true;this.schedule(++this.generation,0);return true;
  }
  async stop():Promise<void>{
    this.running=false;this.generation++;
    if(this.timer!==null)clearTimeout(this.timer);
    this.timer=null;
    // The caller/supervisor owns the hard shutdown deadline.
    await this.active;
  }
}
