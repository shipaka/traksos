// #336: read-only, partial admin overview; never infer global service health.
import type { Db } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { TechnicalAlertAdminRead } from './technicalAlertAdminRead.ts';
import type { TechnicalHttpMetrics } from './technicalHttpMetrics.ts';
import type { TechnicalHttpIngest } from './technicalHttpIngest.ts';
import type { TechnicalProviderMetrics, ProviderOperation } from './technicalProviderMetrics.ts';
const operations:readonly ProviderOperation[]=['sms_send','push_batch','payment_lookup','refund_lookup','invoice_lookup'];
type Source<T>={state:'observed_partial';value:T}|{state:'unknown'|'not_configured';value:null};
function read<T>(configured:boolean,fn:()=>T):Source<T>{
  if(!configured)return {state:'not_configured',value:null};
  try{return {state:'observed_partial',value:fn()};}catch{return {state:'unknown',value:null};}
}
export interface TechnicalOverviewOptions {
  maxAlertAgeMs:number;
  alertLimit:number;
  http?:Pick<TechnicalHttpMetrics,'snapshot'>;
  ingest?:Pick<TechnicalHttpIngest,'status'>;
  providers?:Pick<TechnicalProviderMetrics,'snapshot'>;
  // Trusted runtime wiring must identify actual instrumented real integrations.
  activeProviderOperations:readonly ProviderOperation[];
}
export class TechnicalOverview {
  private readonly alerts:TechnicalAlertAdminRead;
  private readonly options:TechnicalOverviewOptions;
  private readonly active:Set<ProviderOperation>;
  constructor(db:Db,options:TechnicalOverviewOptions){
    if(!Number.isSafeInteger(options.maxAlertAgeMs)||options.maxAlertAgeMs<=0||
       !Number.isSafeInteger(options.alertLimit)||options.alertLimit<1||options.alertLimit>200||
       options.activeProviderOperations.some(o=>!operations.includes(o))||
       new Set(options.activeProviderOperations).size!==options.activeProviderOperations.length||
       (options.activeProviderOperations.length>0&&!options.providers))
      throw new RangeError('invalid technical overview configuration');
    this.options={...options,activeProviderOperations:[...options.activeProviderOperations]};
    this.active=new Set(this.options.activeProviderOperations);
    this.alerts=new TechnicalAlertAdminRead(db);
  }
  async read(actor:AuthUser,nowMs:number){
    const o=this.options;
    // Existing live database ACL runs before any process-local source read.
    const alerts=await this.alerts.list(actor,nowMs,o.maxAlertAgeMs,o.alertLimit);
    return {
      coverage:'partial_sources_only' as const,
      overallHealth:'unknown' as const,
      evaluatedAtMs:nowMs,
      alerts,
      http:read(!!o.http,()=>o.http!.snapshot()),
      httpHistoryWriter:read(!!o.ingest,()=>o.ingest!.status()),
      providers:operations.map(operation=>({operation,
        ...read(this.active.has(operation),()=>o.providers!.snapshot(operation))})),
      // Not wired to this report; this does not assert they are healthy or absent.
      otherSources:{queues:'unknown',backups:'unknown',certificates:'unknown',
        externalObserver:'unknown',hostResourceLimits:'unknown'} as const
    };
  }
}
