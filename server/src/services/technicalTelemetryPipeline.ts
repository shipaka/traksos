// #336: connects measured telemetry to durable history and risk lifecycle.
// Opt-in only: caller supplies stable per-resource series IDs, new run ID per
// process start, explicit policies and one active writer per monitored resource.
import { RuntimeMetricCollector, readNodeRuntimeSnapshot, type RuntimeSnapshot } from './technicalRuntimeMetrics.ts';
import type { BoundedInfrastructureProbe } from './technicalInfrastructureProbes.ts';
import type { TechnicalMetricStore, TechnicalMetric, TechnicalSample } from './technicalMetricStore.ts';
import type { TechnicalAlertStore } from './technicalAlertStore.ts';
import { assessTechnicalRisk, type RiskPolicy, type RiskAssessment } from '../domain/technicalRisk.ts';
import type { AlertPolicy } from '../domain/technicalAlertLifecycle.ts';
import { forecastTechnicalCapacity, type CapacityReading, type CapacityForecast, type CapacityForecastPolicy } from '../domain/technicalCapacityForecast.ts';

const metrics:readonly TechnicalMetric[]=['process_rss_bytes','process_heap_used_bytes','process_cpu_one_core_percent',
  'filesystem_available_bytes','postgres_roundtrip_ms'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validMs=(n:number)=>Number.isSafeInteger(n)&&n>=0;
type MetricPolicy={seriesId:string;risk:RiskPolicy;alert:AlertPolicy;forecast?:CapacityForecastPolicy};
export interface TelemetryPipelineOptions {
  runId:string;
  maxEntries:number;
  maxCpuIntervalMs:number;
  policies:Record<TechnicalMetric,MetricPolicy>;
}
type History=Pick<TechnicalMetricStore,'record'>;
type Alerts=Pick<TechnicalAlertStore,'evaluate'>;
type Probe=Pick<BoundedInfrastructureProbe,'sample'>;
type MetricResult={metric:TechnicalMetric;status:'recorded'|'history_unavailable'|'alert_unavailable'|'invalid_observation';
  assessment:RiskAssessment|null;forecast:CapacityForecast|null;notices:number};
const unknown=():RiskAssessment=>({level:'unknown',reason:'no_samples',observed:null,observedAtMs:null,sustainedForMs:null,threshold:null});
export class TechnicalTelemetryPipeline {
  private active=false;
  private readonly collector:RuntimeMetricCollector;
  private readonly policies:TelemetryPipelineOptions['policies'];
  private readonly histories=new Map<TechnicalMetric,CapacityReading[]>();
  private readonly last=new Map<TechnicalMetric,number>();
  // On startup/failure, explicitly break previous durable recovery continuity.
  // This may generate a telemetry-loss/restored pair on restart, not a recovery.
  private readonly discontinuous=new Set<TechnicalMetric>(metrics);

  constructor(private readonly history:History,private readonly alerts:Alerts,
    private readonly disk:Probe,private readonly postgres:Probe,
    private readonly options:TelemetryPipelineOptions,
    private readonly runtime:()=>RuntimeSnapshot=readNodeRuntimeSnapshot,
    private readonly now:()=>number=Date.now){
    if(!uuid.test(options.runId)||!Number.isSafeInteger(options.maxEntries)||options.maxEntries<1||options.maxEntries>1000)
      throw new RangeError('invalid telemetry pipeline bounds');
    this.collector=new RuntimeMetricCollector(options.maxCpuIntervalMs);
    this.policies=structuredClone(options.policies);
    const ids=new Set<string>();
    for(const metric of metrics){
      const p=this.policies[metric];
      if(!p||!uuid.test(p.seriesId)||ids.has(p.seriesId))throw new RangeError('invalid telemetry series policy');
      ids.add(p.seriesId);
      assessTechnicalRisk([],p.risk,0);
      if(p.forecast)forecastTechnicalCapacity([],p.forecast,0);
      if(![p.alert.recoveryForMs,p.alert.recoveryMaxGapMs,p.alert.reminderEveryMs].every(validMs)||
         p.alert.recoveryMaxGapMs===0||p.alert.reminderEveryMs===0)throw new RangeError('invalid telemetry alert policy');
    }
  }
  get inFlight(){return this.active;}
  private reset(metric:TechnicalMetric){this.histories.delete(metric);this.discontinuous.add(metric);}
  private async process(s:TechnicalSample):Promise<MetricResult>{
    const p=this.policies[s.metric];
    const fail=(status:MetricResult['status']):MetricResult=>{
      this.reset(s.metric);return {metric:s.metric,status,assessment:null,forecast:null,notices:0};
    };
    const before=this.now(),last=this.last.get(s.metric);
    if(!validMs(before)||!validMs(s.observedAtMs)||s.observedAtMs>before||
       (last!==undefined&&s.observedAtMs<=last))return fail('invalid_observation');
    this.last.set(s.metric,s.observedAtMs);
    try{await this.history.record(s);}catch{return fail('history_unavailable');}
    const at=this.now();
    if(!validMs(at)||at<s.observedAtMs)return fail('invalid_observation');
    const previous=this.histories.get(s.metric)??[];
    const readings=[...previous,{atMs:s.observedAtMs,value:s.value}].slice(-this.options.maxEntries);
    this.histories.set(s.metric,readings);
    const suffix:{atMs:number;value:number}[]=[];
    for(let i=readings.length-1;i>=0;i--){
      const r=readings[i]!;if(r.value===null)break;
      suffix.push({atMs:r.atMs,value:r.value});
    }
    const assessment=assessTechnicalRisk(suffix.reverse(),p.risk,at);
    const forecast=p.forecast?forecastTechnicalCapacity(readings,p.forecast,at):null;
    let notices=0;
    try{
      if(this.discontinuous.has(s.metric)){
        const broken=await this.alerts.evaluate(p.seriesId,s.metric,unknown(),at,p.alert);
        notices+=broken.notices.length;
        this.discontinuous.delete(s.metric);
      }
      const evaluated=await this.alerts.evaluate(p.seriesId,s.metric,assessment,at,p.alert);
      notices+=evaluated.notices.length;
    }catch{return fail('alert_unavailable');}
    return {metric:s.metric,status:'recorded',assessment,forecast,notices};
  }

  async runOnce():Promise<{state:'complete'|'partial'|'busy'|'source_failed';metrics:MetricResult[]}>{
    if(this.active)return {state:'busy',metrics:[]};
    this.active=true;
    try{
      const snapshot=this.runtime();
      const runtime=this.collector.collect(snapshot);
      const probes=await Promise.all([this.disk.sample(),this.postgres.sample()]);
      if(probes[0]?.metric!=='filesystem_available_bytes'||probes[1]?.metric!=='postgres_roundtrip_ms')
        throw new Error('invalid infrastructure probe identity');
      const samples:TechnicalSample[]=[
        ...runtime.map(r=>({runId:this.options.runId,metric:r.metric,observedAtMs:snapshot.atMs,
          value:r.sample?.value??null,status:r.missing??'observed' as const})),
        ...probes.map(r=>({runId:this.options.runId,metric:r.metric,observedAtMs:r.atMs,value:r.value,status:r.status}))
      ];
      const results:MetricResult[]=[];
      for(const s of samples)results.push(await this.process(s));
      return {state:results.every(r=>r.status==='recorded')?'complete':'partial',metrics:results};
    }catch{
      for(const metric of metrics)this.reset(metric);
      return {state:'source_failed',metrics:[]};
    }finally{this.active=false;}
  }
}
