// #336: bounded process-local HTTP response aggregates, no request identity or
// database I/O. This describes observed Node responses, not client-side latency.
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';

type Bucket={completed:number;serverErrors:number;abandoned:number;invalid:number;histogram:number[]};
export type ClosedHttpBucket=Bucket & {index:number};
export interface ClosedHttpBatch {
  epochId:string; bucketMs:number; durationBoundsMs:number[];
  firstRetainedIndex:number; nextIndex:number; buckets:ClosedHttpBucket[];
}
export interface HttpMetricPolicy {
  bucketMs:number;
  windowBuckets:number;
  minResponses:number;
  durationBoundsMs:readonly number[];
}
type ResponseObservation={statusCode:number;writableFinished:boolean;
  once(event:'finish'|'close',listener:()=>void):unknown;
  removeListener(event:'finish'|'close',listener:()=>void):unknown};
type Percentile={upperBoundMs:number|null;state:'observed'|'insufficient'|'overflow'|'invalid'};
const safe=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export class TechnicalHttpMetrics {
  private readonly buckets=new Map<number,Bucket>();
  private readonly observedResponses=new WeakSet<ResponseObservation>();
  private readonly bounds:number[];
  private readonly policy:HttpMetricPolicy;
  private lastTime:number;
  private firstBucket:number;
  private epochId=randomUUID();
  constructor(policy:HttpMetricPolicy,private readonly now:()=>number=()=>performance.now()){
    if(!safe(policy.bucketMs)||policy.bucketMs===0||!safe(policy.windowBuckets)||policy.windowBuckets<1||
       policy.windowBuckets>120||!safe(policy.minResponses)||policy.minResponses<1||
       policy.durationBoundsMs.length<1||policy.durationBoundsMs.length>100||
       policy.durationBoundsMs.some((v,i)=>!Number.isFinite(v)||v<=0||(i>0&&v<=policy.durationBoundsMs[i-1]!))||
       !Number.isSafeInteger(policy.bucketMs*policy.windowBuckets))
      throw new RangeError('invalid HTTP telemetry policy');
    this.bounds=[...policy.durationBoundsMs];this.policy={...policy,durationBoundsMs:this.bounds};
    this.lastTime=this.now();
    if(!Number.isFinite(this.lastTime)||this.lastTime<0)throw new RangeError('invalid monotonic clock');
    this.firstBucket=Math.floor(this.lastTime/policy.bucketMs)+1; // first full interval
  }
  private advance(at:number):number|null{
    const index=Math.floor(at/this.policy.bucketMs);
    if(!Number.isFinite(at)||at<0||!safe(index)||index===Number.MAX_SAFE_INTEGER){
      this.buckets.clear();this.lastTime=NaN;return null;
    }
    if(!Number.isFinite(this.lastTime)||at<this.lastTime){
      this.buckets.clear();this.epochId=randomUUID();this.firstBucket=index+1;this.lastTime=at;return null;
    }
    this.lastTime=at;
    for(const key of this.buckets.keys())if(key<index-this.policy.windowBuckets)this.buckets.delete(key);
    return index;
  }
  record(durationMs:number,statusCode:number|null):void{
    this.recordAt(this.advance(this.now()),durationMs,statusCode);
  }
  private recordAt(index:number|null,durationMs:number,statusCode:number|null):void{
    if(index===null||index<this.firstBucket)return;
    let b=this.buckets.get(index);
    if(!b){b={completed:0,serverErrors:0,abandoned:0,invalid:0,histogram:Array(this.bounds.length+1).fill(0)};this.buckets.set(index,b);}
    if(!Number.isFinite(durationMs)||durationMs<0||
       (statusCode!==null&&(!Number.isInteger(statusCode)||statusCode<100||statusCode>599))){b.invalid++;return;}
    if(statusCode===null){b.abandoned++;return;}
    b.completed++;
    if(statusCode>=500)b.serverErrors++;
    const bin=this.bounds.findIndex(bound=>durationMs<=bound);
    b.histogram[bin<0?this.bounds.length:bin]!++;
  }
  // Repeated registration of the same response is ignored, without keeping it alive.
  // Attach before the handler begins.
  // 'finish' means written to Node transport, not received by the client.
  observeResponse(response:ResponseObservation):void{
    if(this.observedResponses.has(response))return;
    this.observedResponses.add(response);
    const started=this.now();
    const startedIndex=this.advance(started),epochId=this.epochId;
    let done=false;
    const finish=()=>complete(response.statusCode);
    const close=()=>complete(response.writableFinished?response.statusCode:null);
    const complete=(status:number|null)=>{
      if(done)return;
      done=true;
      response.removeListener('finish',finish);response.removeListener('close',close);
      const ended=this.now();
      const endedIndex=this.advance(ended);
      if(endedIndex!==null&&startedIndex!==null&&epochId===this.epochId)
        this.recordAt(endedIndex,ended-started,status);
    };
    response.once('finish',finish);response.once('close',close);
  }
  // Export only full, closed, retained intervals. No current bucket, no wall
  // clock inference, no synthetic zeros for periods already lost to retention.
  closedBuckets():ClosedHttpBatch|null{
    const index=this.advance(this.now());
    if(index===null)return null;
    const firstRetainedIndex=Math.min(index,Math.max(this.firstBucket,index-this.policy.windowBuckets));
    const buckets:ClosedHttpBucket[]=[];
    for(let i=firstRetainedIndex;i<index;i++){
      const b=this.buckets.get(i)??{completed:0,serverErrors:0,abandoned:0,invalid:0,histogram:Array(this.bounds.length+1).fill(0)};
      buckets.push({...b,index:i,histogram:[...b.histogram]});
    }
    return {epochId:this.epochId,bucketMs:this.policy.bucketMs,durationBoundsMs:[...this.bounds],firstRetainedIndex,nextIndex:index,buckets};
  }
  snapshot(){
    const index=this.advance(this.now());
    const start=index===null?null:index-this.policy.windowBuckets;
    let completed=0,serverErrors=0,abandoned=0,invalid=0;
    const histogram:number[]=Array(this.bounds.length+1).fill(0);
    if(start!==null&&index!==null)for(const [key,b] of this.buckets){
      if(key<start||key>=index)continue;
      completed+=b.completed;serverErrors+=b.serverErrors;abandoned+=b.abandoned;invalid+=b.invalid;
      for(let i=0;i<histogram.length;i++)histogram[i]!+=b.histogram[i]!;
    }
    const completeWindow=start!==null&&start>=this.firstBucket;
    const valid=completeWindow&&invalid===0&&[completed,serverErrors,abandoned].every(safe);
    const percentile=(fraction:number):Percentile=>{
      if(!valid)return {upperBoundMs:null,state:'invalid'};
      if(completed<this.policy.minResponses)return {upperBoundMs:null,state:'insufficient'};
      const rank=Math.ceil(completed*fraction);
      let count=0;
      for(let i=0;i<histogram.length;i++){
        count+=histogram[i]!;
        if(count>=rank)return i<this.bounds.length?{upperBoundMs:this.bounds[i]!,state:'observed'}:{upperBoundMs:null,state:'overflow'};
      }
      return {upperBoundMs:null,state:'invalid'};
    };
    return {coverage:'completed_node_response_window' as const,completeWindow,
      windowMs:this.policy.bucketMs*this.policy.windowBuckets,completed,serverErrors,abandoned,invalid,
      errorRate:valid&&completed>=this.policy.minResponses?serverErrors/completed:null,
      p95:percentile(0.95),p99:percentile(0.99)};
  }
}
