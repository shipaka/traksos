import type {Db} from '../db/index.ts';
import type {ConsentBudgetLane} from './nextWorkConsentBudget.ts';
export interface ConsentRetentionPolicy{enabled:boolean;retentionMinutes:number;batchSize:number}
export type ConsentRetentionResult={kind:'skipped'}|{kind:'completed';deleted:number};
const lanes=['read','enable','withdraw'] as const;
const integer=(x:unknown)=>typeof x==='number'||typeof x==='string'&&/^\d{1,15}$/.test(x)?Number(x):NaN;
const valid=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const skipped=():ConsentRetentionResult=>({kind:'skipped'});
/** Internal bounded maintenance only; not account erasure or a scheduler.
 * One lane per call, same writer lock, never delete global clock fence. */
export class NextWorkConsentBudgetRetention{
  constructor(private readonly db:Db,private readonly policy:ConsentRetentionPolicy){}
  async prune(lane:ConsentBudgetLane):Promise<ConsentRetentionResult>{
    const p={...this.policy};
    if(this.db.driver!=='pg'||p.enabled!==true||!lanes.includes(lane)||
      !Number.isSafeInteger(p.retentionMinutes)||p.retentionMinutes<1||p.retentionMinutes>525600||
      !Number.isSafeInteger(p.batchSize)||p.batchSize<1||p.batchSize>1000)return skipped();
    try{return await this.db.tx(async q=>{
      const lock=await q.one<{ok:boolean}>('select pg_try_advisory_xact_lock(hashtext($1)) as ok',['next-work-consent-budget:v1:'+lane]);
      if(lock?.ok!==true)return skipped();
      const f=await q.one<{now_min:string|number;minute:string|number;used:number}>(`
        select floor(extract(epoch from clock_timestamp())/60)::bigint as now_min,minute,used
        from next_work_consent_budget where lane=$1 and kind='global' and subject='*'`,[lane]);
      const n=integer(f?.now_min),m=integer(f?.minute),u=integer(f?.used);
      if(!valid(n)||!valid(m)||m>n||!valid(u)||u<1||u>100000)return skipped();
      const cutoff=m-p.retentionMinutes;if(cutoff<=0)return {kind:'completed',deleted:0};
      const r=await q.one<{deleted:string|number}>(`
        with victims as (
          select kind,subject from next_work_consent_budget
          where lane=$1 and kind in ('actor','session') and minute<$2
          order by minute,kind,subject limit $3
        ), removed as (
          delete from next_work_consent_budget b using victims v
          where b.lane=$1 and b.kind=v.kind and b.subject=v.subject
            and b.kind in ('actor','session') and b.minute<$2 returning 1
        ) select count(*)::int as deleted from removed`,[lane,cutoff,p.batchSize]);
      const deleted=integer(r?.deleted);
      if(!valid(deleted)||deleted>p.batchSize)throw Error('invalid retention result');
      return {kind:'completed',deleted};
    });}catch{return skipped();}
  }
}
