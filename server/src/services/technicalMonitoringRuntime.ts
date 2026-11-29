// #336: assemble the monitoring modules without changing the server entrypoint.
// The deployment owner must supply measured/approved policy and ensure exactly
// one writer per series. No policy defaults and no implicit production start.
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import type { Db } from '../db/index.ts';
import type { Deps } from '../app.ts';
import { TechnicalHttpMetrics, type HttpMetricPolicy } from './technicalHttpMetrics.ts';
import { TechnicalHttpHistory } from './technicalHttpHistory.ts';
import { TechnicalHttpIngest, type HttpIngestPolicy } from './technicalHttpIngest.ts';
import { TechnicalProviderMetrics, type ProviderMetricPolicy, type ProviderOperation } from './technicalProviderMetrics.ts';
import { TechnicalTelemetryPipeline, type TelemetryPipelineOptions } from './technicalTelemetryPipeline.ts';
import { TechnicalMetricStore } from './technicalMetricStore.ts';
import { TechnicalAlertStore } from './technicalAlertStore.ts';
import { BoundedInfrastructureProbe, readFilesystemAvailableBytes, readPostgresRoundtripMs } from './technicalInfrastructureProbes.ts';

export interface TechnicalRuntimeGate {
  enabled:boolean; production:boolean; sandbox:boolean; singleWriterConfirmed:boolean;
}
export interface TechnicalRuntimePolicy {
  filesystemPath:string;
  probeTimeoutMs:number;
  sampleIntervalMs:number;
  telemetry:Omit<TelemetryPipelineOptions,'runId'>;
  http:HttpMetricPolicy;
  ingest:HttpIngestPolicy;
  providers:ProviderMetricPolicy;
  activeProviderOperations:readonly Extract<ProviderOperation,'sms_send'|'push_batch'|'invoice_lookup'>[];
  maxAlertAgeMs:number;
  alertLimit:number;
}
type AppMonitoringDeps=Pick<Deps,'technicalHttpMetrics'|'technicalProviderObserver'|'technicalAlertMaxAgeMs'|'technicalOverview'>;
type Cycle=Awaited<ReturnType<TechnicalTelemetryPipeline['runOnce']>>;
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;

export class TechnicalMonitoringRuntime {
  readonly appDeps:AppMonitoringDeps;
  private readonly pipeline:TechnicalTelemetryPipeline;
  private readonly ingest:TechnicalHttpIngest;
  private readonly disk:BoundedInfrastructureProbe;
  private readonly postgres:BoundedInfrastructureProbe;
  private readonly intervalMs:number;
  private lifecycle:'prepared'|'running'|'stopping'|'stopped'='prepared';
  private timer:ReturnType<typeof setTimeout>|null=null;
  private active:Promise<void>|null=null;
  private lastCycle:Cycle['state']|null=null;
  private draining:Promise<void>|null=null;

  constructor(db:Db,policy:TechnicalRuntimePolicy){
    if(db.driver!=='pg'||typeof policy.filesystemPath!=='string'||!isAbsolute(policy.filesystemPath)||
       policy.filesystemPath.includes('\0')||!positive(policy.probeTimeoutMs)||!positive(policy.sampleIntervalMs)||
       !positive(policy.maxAlertAgeMs)||!Number.isSafeInteger(policy.alertLimit)||policy.alertLimit<1||policy.alertLimit>200||
       policy.activeProviderOperations.some(o=>!['sms_send','push_batch','invoice_lookup'].includes(o))||
       new Set(policy.activeProviderOperations).size!==policy.activeProviderOperations.length)
      throw new RangeError('invalid technical runtime policy');
    const p=structuredClone(policy);
    this.intervalMs=p.sampleIntervalMs;
    const http=new TechnicalHttpMetrics(p.http),providers=new TechnicalProviderMetrics(p.providers);
    this.ingest=new TechnicalHttpIngest(http,new TechnicalHttpHistory(db),p.ingest);
    this.disk=new BoundedInfrastructureProbe('filesystem_available_bytes',p.probeTimeoutMs,()=>readFilesystemAvailableBytes(p.filesystemPath));
    this.postgres=new BoundedInfrastructureProbe('postgres_roundtrip_ms',p.probeTimeoutMs,()=>readPostgresRoundtripMs(db));
    this.pipeline=new TechnicalTelemetryPipeline(new TechnicalMetricStore(db),new TechnicalAlertStore(db),this.disk,this.postgres,
      {...p.telemetry,runId:randomUUID()});
    this.appDeps={
      technicalHttpMetrics:http,
      technicalProviderObserver:providers,
      technicalAlertMaxAgeMs:p.maxAlertAgeMs,
      technicalOverview:{http,ingest:this.ingest,providers,maxAlertAgeMs:p.maxAlertAgeMs,
        alertLimit:p.alertLimit,activeProviderOperations:p.activeProviderOperations}
    };
  }
  // Completion-relative scheduling: never accumulate periodic overlapping cycles.
  private schedule(delay:number){
    if(this.lifecycle!=='running')return;
    this.timer=setTimeout(()=>{
      this.timer=null;
      if(this.lifecycle!=='running')return;
      const work=Promise.resolve().then(()=>this.pipeline.runOnce()).then(r=>{
        this.lastCycle=r.state;
      }).catch(()=>{this.lastCycle='source_failed';}).finally(()=>{
        this.active=null;this.schedule(this.intervalMs);
      });
      this.active=work;
    },delay);
    this.timer.unref();
  }
  start():boolean{
    if(this.lifecycle!=='prepared')return false;
    if(!this.ingest.start())return false;
    this.lifecycle='running';this.schedule(0);return true;
  }
  status(){
    return {lifecycle:this.lifecycle,cycleInFlight:this.active!==null,lastCycle:this.lastCycle,
      history:this.ingest.status(),probeInFlight:this.disk.inFlight||this.postgres.inFlight};
  }
  stop():Promise<void>{
    if(this.draining)return this.draining;
    this.lifecycle='stopping';
    if(this.timer!==null)clearTimeout(this.timer);
    this.timer=null;
    // Stop scheduling before waiting. A reporting timeout is not cancellation.
    // A reporting timeout can precede actual I/O completion. Drain the
    // cycle first, then seal probes and await their underlying operations.
    // A supervisor must enforce the outer hard shutdown deadline.
    this.draining=Promise.all([this.active,this.ingest.stop()]).then(async()=>{
      await Promise.all([this.disk.sealAndDrain(),this.postgres.sealAndDrain()]);
      this.lifecycle='stopped';
    });
    return this.draining;
  }
}
export function prepareTechnicalMonitoringRuntime(db:Db,gate:TechnicalRuntimeGate,policy?:TechnicalRuntimePolicy){
  if(gate.enabled!==true||gate.production!==true||gate.sandbox!==false||
     gate.singleWriterConfirmed!==true||db.driver!=='pg')return null;
  if(!policy)throw new RangeError('missing approved technical runtime policy');
  return new TechnicalMonitoringRuntime(db,policy);
}
