import type {Db} from '../db/index.ts';
import {INVITE_HINT_BUDGET_LOCK} from './nextWorkInviteHintBudget.ts';

export interface InviteHintBudgetRetentionPolicy {
  enabled:boolean;
  retentionMinutes:number;
  batchSize:number;
}
export type InviteHintBudgetRetentionResult =
  | {kind:'skipped'}
  | {kind:'completed';deleted:number};
const skipped=():InviteHintBudgetRetentionResult=>({kind:'skipped'});
function integer(x:unknown):number{
  if(typeof x!=='number'&&(typeof x!=='string'||!/^\d{1,15}$/.test(x)))return NaN;
  const n=Number(x);return Number.isSafeInteger(n)&&n>=0?n:NaN;
}

/** Internal maintenance candidate. Not a scheduler or account-erasure API.
 * All writers and cleaners must share the admission lock. Retention is
 * anchored to the persisted global minute, never just a wall-clock jump.
 */
export class NextWorkInviteHintBudgetRetention {
  constructor(private readonly db:Db,private readonly policy:InviteHintBudgetRetentionPolicy){}
  async prune():Promise<InviteHintBudgetRetentionResult>{
    const p={...this.policy};
    if(p.enabled!==true||this.db.driver!=='pg'||
      !Number.isSafeInteger(p.retentionMinutes)||p.retentionMinutes<1||p.retentionMinutes>525600||
      !Number.isSafeInteger(p.batchSize)||p.batchSize<1||p.batchSize>1000)return skipped();
    try{
      return await this.db.tx(async q=>{
        const lock=await q.one<{ok:boolean}>('select pg_try_advisory_xact_lock(hashtext($1)) as ok',
          [INVITE_HINT_BUDGET_LOCK]);
        if(lock?.ok!==true)return skipped();
        const clock=await q.one<{minute:string|number;watermark:string|number;used:number}>(`
          select floor(extract(epoch from clock_timestamp())/60)::bigint as minute,
                 minute as watermark,used
          from next_work_invite_hint_budget where kind='global' and subject='*'`);
        const now=integer(clock?.minute),watermark=integer(clock?.watermark),used=integer(clock?.used);
        if(!Number.isFinite(now)||!Number.isFinite(watermark)||watermark>now||
          !Number.isFinite(used)||used<1||used>100000)return skipped();
        const cutoff=watermark-p.retentionMinutes;
        if(cutoff<=0)return {kind:'completed',deleted:0};
        const row=await q.one<{deleted:string|number}>(`
          with victims as (
            select kind,subject from next_work_invite_hint_budget
            where kind in ('actor','session') and minute < $1
            order by minute,kind,subject limit $2
          ), removed as (
            delete from next_work_invite_hint_budget b using victims v
            where b.kind=v.kind and b.subject=v.subject
              and b.kind in ('actor','session') and b.minute < $1
            returning 1
          ) select count(*)::int as deleted from removed`,[cutoff,p.batchSize]);
        const deleted=integer(row?.deleted);
        if(!Number.isFinite(deleted)||deleted>p.batchSize)throw new Error('invalid retention result');
        return {kind:'completed',deleted};
      });
    }catch{return skipped();}
  }
}
