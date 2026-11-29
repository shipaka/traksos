// #336: passive process-local aggregate of provider calls, not delivery receipts.
// Never retain request/response payloads, recipients, identifiers or error text.
import { performance } from 'node:perf_hooks';
const operations=['sms_send','push_batch','payment_lookup','refund_lookup','invoice_lookup'] as const;
const outcomes=['completed','rejected','ambiguous','timeout','no_recipient'] as const;
export type ProviderOperation=typeof operations[number];
export type ProviderOutcome=typeof outcomes[number];
type Counts=Record<ProviderOutcome,number>;
type Bucket={counts:Counts;invalid:number;latencies:number[]};
const emptyCounts=():Counts=>({completed:0,rejected:0,ambiguous:0,timeout:0,no_recipient:0});
export interface ProviderMetricPolicy {
  bucketMs:number;windowBuckets:number;minCalls:number;durationBoundsMs:readonly number[];
}
const safe=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export class TechnicalProviderMetrics {
  private readonly buckets=new Map<number,Map<ProviderOperation,Bucket>>();
  private readonly policy:ProviderMetricPolicy;
  private last:number;
  private first:number;
  private epoch=0;
  constructor(policy:ProviderMetricPolicy,private readonly now:()=>number=()=>performance.now()){
    if(!safe(policy.bucketMs)||policy.bucketMs===0||!safe(policy.windowBuckets)||
       policy.windowBuckets<1||policy.windowBuckets>120||!safe(policy.minCalls)||policy.minCalls<1||
       policy.durationBoundsMs.length<1||policy.durationBoundsMs.length>100||
       policy.durationBoundsMs.some((n,i)=>!Number.isFinite(n)||n<=0||(i>0&&n<=policy.durationBoundsMs[i-1]!))||
       !Number.isSafeInteger(policy.bucketMs*policy.windowBuckets))throw new RangeError('invalid provider metric policy');
    this.policy={...policy,durationBoundsMs:[...policy.durationBoundsMs]};
    this.last=this.now();
    if(!Number.isFinite(this.last)||this.last<0)throw new RangeError('invalid monotonic clock');
    this.first=Math.floor(this.last/policy.bucketMs)+1;
  }
  private advance(at:number):number|null{
    const index=Math.floor(at/this.policy.bucketMs);
    if(!Number.isFinite(at)||at<0||!safe(index)||index===Number.MAX_SAFE_INTEGER){
      this.buckets.clear();this.last=NaN;this.epoch++;return null;
    }
    if(!Number.isFinite(this.last)||at<this.last){
      this.buckets.clear();this.last=at;this.first=index+1;this.epoch++;return null;
    }
    this.last=at;
    for(const key of this.buckets.keys())if(key<index-this.policy.windowBuckets)this.buckets.delete(key);
    return index;
  }
  // A caller supplies a classification once the existing operation settles.
  // This method does not invoke the provider, retry it or infer acceptance.
  begin(operation:ProviderOperation):(outcome:ProviderOutcome)=>void{
    if(!operations.includes(operation))throw new RangeError('invalid provider operation');
    const started=this.now(),index=this.advance(started),epoch=this.epoch;
    let completed=false;
    return outcome=>{
      if(completed)return;completed=true;
      const ended=this.now(),end=this.advance(ended);
      if(index===null||end===null||epoch!==this.epoch||end<this.first)return;
      let byOperation=this.buckets.get(end);
      if(!byOperation){byOperation=new Map();this.buckets.set(end,byOperation);}
      let b=byOperation.get(operation);
      if(!b){b={counts:emptyCounts(),invalid:0,latencies:Array(this.policy.durationBoundsMs.length+1).fill(0)};byOperation.set(operation,b);}
      const duration=ended-started;
      if(!outcomes.includes(outcome)||!Number.isFinite(duration)||duration<0){b.invalid++;return;}
      b.counts[outcome]++;
      if(outcome==='no_recipient')return;
      const i=this.policy.durationBoundsMs.findIndex(bound=>duration<=bound);
      b.latencies[i<0?this.policy.durationBoundsMs.length:i]!++;
    };
  }
  snapshot(operation:ProviderOperation){
    if(!operations.includes(operation))throw new RangeError('invalid provider operation');
    const end=this.advance(this.now()),start=end===null?null:end-this.policy.windowBuckets;
    const counts=emptyCounts(),latencies:number[]=Array(this.policy.durationBoundsMs.length+1).fill(0);
    let invalid=0;
    if(start!==null&&end!==null)for(const [index,byOperation] of this.buckets){
      if(index<start||index>=end)continue;
      const b=byOperation.get(operation);if(!b)continue;
      for(const o of outcomes)counts[o]+=b.counts[o];
      for(let i=0;i<latencies.length;i++)latencies[i]!+=b.latencies[i]!;
      invalid+=b.invalid;
    }
    const calls=counts.completed+counts.rejected+counts.ambiguous+counts.timeout;
    const completeWindow=start!==null&&start>=this.first;
    const valid=completeWindow&&invalid===0&&safe(calls)&&outcomes.every(o=>safe(counts[o]));
    const available=valid&&calls>=this.policy.minCalls;
    const percentile=(fraction:number)=>{
      if(!available)return {state:valid?'insufficient':'invalid',upperBoundMs:null};
      const rank=Math.ceil(fraction*calls);let sum=0;
      for(let i=0;i<latencies.length;i++){
        sum+=latencies[i]!;
        if(sum>=rank)return i<this.policy.durationBoundsMs.length?
          {state:'observed',upperBoundMs:this.policy.durationBoundsMs[i]!}:{state:'overflow',upperBoundMs:null};
      }
      return {state:'invalid',upperBoundMs:null};
    };
    return {operation,coverage:'settled_provider_calls_only' as const,completeWindow,
      windowMs:this.policy.bucketMs*this.policy.windowBuckets,calls,counts,invalid,
      rejectedRate:available?counts.rejected/calls:null,
      ambiguousRate:available?(counts.ambiguous+counts.timeout)/calls:null,
      timeoutRate:available?counts.timeout/calls:null,p95:percentile(0.95),p99:percentile(0.99)};
  }
}
