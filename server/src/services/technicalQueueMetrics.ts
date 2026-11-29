// #336: bounded, read-only observations of existing durable work cohorts.
// A row in a manual-review cohort is not a queued transfer or bank receipt.
import type { Db } from '../db/index.ts';
const sources={
  no_performer_pending:{table:'order_no_performer_alerts',where:'handled_at is null',kind:'queue'},
  developer_due:{table:'admin_developer_reports',where:"status='queued' and delivery_sent_at is null and delivery_next_at<=now() and (delivery_lease_until is null or delivery_lease_until<now())",kind:'queue'},
  developer_leased:{table:'admin_developer_reports',where:"status='queued' and delivery_sent_at is null and delivery_lease_until>=now()",kind:'leased'},
  developer_deferred:{table:'admin_developer_reports',where:"status='queued' and delivery_sent_at is null and delivery_next_at>now() and (delivery_lease_until is null or delivery_lease_until<now())",kind:'deferred'},
  refund_unresolved:{table:'payment_refund_requests',where:"status in ('processing','pending')",kind:'unresolved'},
  refund_review:{table:'payment_refund_requests',where:"status='needs_review'",kind:'review'},
  invoice_sending:{table:'tochka_invoice_documents',where:"status='sending'",kind:'unresolved'},
  invoice_review:{table:'tochka_invoice_documents',where:"status='needs_review'",kind:'review'}
} as const;
export type QueueMetricSource=keyof typeof sources;
export type QueueMetricObservation={
  source:QueueMetricSource;kind:typeof sources[QueueMetricSource]['kind'];
  status:'observed'|'unavailable'|'disabled';count:number|null;countIsLowerBound:boolean;
  oldestAgeMs:number|null;observedAtMs:number|null;
};
export class TechnicalQueueMetrics {
  private readonly enabled:Set<QueueMetricSource>;
  constructor(private readonly db:Pick<Db,'one'>,enabled:readonly QueueMetricSource[],private readonly cap:number){
    if(!Number.isSafeInteger(cap)||cap<1||cap>5000||
       enabled.some(s=>!Object.hasOwn(sources,s))||new Set(enabled).size!==enabled.length)
      throw new RangeError('invalid queue observation policy');
    this.enabled=new Set(enabled);
  }
  async sample(source:QueueMetricSource):Promise<QueueMetricObservation>{
    if(!Object.hasOwn(sources,source))throw new RangeError('invalid queue source');
    const config=sources[source];
    const unavailable=(status:'unavailable'|'disabled'):QueueMetricObservation=>({
      source,kind:config.kind,status,count:null,countIsLowerBound:false,oldestAgeMs:null,observedAtMs:null});
    if(!this.enabled.has(source))return unavailable('disabled');
    try{
      // SQL fragments originate exclusively from the static allowlist above.
      // LIMIT bounds returned rows, not necessarily database scan/sort effort.
      const row=await this.db.one<{n:string;age_ms:string|null;at_ms:string}>(`
        WITH cohort AS (
          SELECT created_at FROM ${config.table} WHERE ${config.where}
          ORDER BY created_at LIMIT $1
        )
        SELECT count(*)::text AS n,
          floor(extract(epoch from (now()-min(created_at)))*1000)::text AS age_ms,
          floor(extract(epoch from now())*1000)::text AS at_ms FROM cohort
      `,[this.cap+1]);
      if(!row)return unavailable('unavailable');
      const count=Number(row.n),at=Number(row.at_ms),age=row.age_ms===null?null:Number(row.age_ms);
      if(!Number.isSafeInteger(count)||count<0||count>this.cap+1||!Number.isSafeInteger(at)||at<0||
        (count===0?age!==null:age===null||!Number.isSafeInteger(age)||age<0))
        return unavailable('unavailable');
      return {source,kind:config.kind,status:'observed',count:Math.min(count,this.cap),
        countIsLowerBound:count>this.cap,oldestAgeMs:age,observedAtMs:at};
    }catch{return unavailable('unavailable');}
  }
}
