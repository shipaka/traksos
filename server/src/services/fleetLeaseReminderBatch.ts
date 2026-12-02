import type {Db,Queryable} from '../db/index.ts';
import {planFleetLeaseReminders,type LeaseReminderSnapshot,type LeaseReminderCandidate} from '../domain/fleetLeaseReminder.ts';
import {storeFleetLeaseReminder,type LeaseReminderAuthority} from './fleetLeaseReminderInbox.ts';

export type LeaseReminderBatchScope={organizationId:string;recipientId:string};
export interface LeaseReminderBatchSource {
  // Trusted worker only. Independent complete authorized snapshot, current
  // recipient, opt-in and organization authority. No caller-supplied rows.
  read(q:Queryable,scope:LeaseReminderBatchScope):Promise<LeaseReminderSnapshot|null>;
}
export type LeaseReminderBatchResult={
  status:'complete'|'partial'|'unavailable'|'disabled';
  examined:number;stored:number;duplicate:number;stale:number;unavailable:number;
  more:boolean;
};
type Dependencies={
  source:LeaseReminderBatchSource;authority:LeaseReminderAuthority;
  // Live trusted worker/production gate; must also be enforced under canonical
  // write locks by authority.readLocked. Not an HTTP or global scheduler gate.
  enabled:()=>boolean;
};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const result=(status:LeaseReminderBatchResult['status']):LeaseReminderBatchResult=>
  ({status,examined:0,stored:0,duplicate:0,stale:0,unavailable:0,more:false});

/** One bounded recipient batch. Not a scheduler, persistent queue or push
 * transport. A restart can replan the same day; receipt lookup is an
 * optimization, never authorization or the actual deduplication fence.
 */
export async function storeFleetLeaseReminderBatch(db:Db,scope:LeaseReminderBatchScope,
  deps:Dependencies,limit:number):Promise<LeaseReminderBatchResult>{
  if(db.driver!=='pg'||!scope||!id(scope.organizationId)||!uuid(scope.recipientId)||
    !Number.isInteger(limit)||limit<1||limit>100)return result('unavailable');
  const target={...scope};
  let candidates:LeaseReminderCandidate[];
  try{
    if(deps.enabled()!==true)return result('disabled');
    const pending=await db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      const today=await q.one<{day:string}>(
        "select to_char(clock_timestamp() at time zone 'Europe/Moscow','YYYY-MM-DD') as day");
      const evidence=await deps.source.read(q,{...target});
      if(!today||!evidence||evidence.snapshot?.organizationId!==target.organizationId||
        evidence.policy?.recipientId!==target.recipientId||evidence.snapshot.asOf!==today.day)return null;
      const plan=planFleetLeaseReminders(evidence);
      if(plan.status!=='complete'||plan.candidates.length>5000)return null;
      if(!plan.candidates.length)return [];
      const keys=plan.candidates.map(c=>c.receiptKey),wanted=new Set(keys);
      if(wanted.size!==keys.length)return null;
      const seen=await q.query<{receipt_key:string}>(
        'select receipt_key from fleet_lease_reminder_receipts where receipt_key=any($1::text[])',[keys]);
      if(!Array.isArray(seen)||seen.length>keys.length)return null;
      const existing=new Set<string>();
      for(const row of seen){
        if(!row||!wanted.has(row.receipt_key)||existing.has(row.receipt_key))return null;
        existing.add(row.receipt_key);
      }
      return plan.candidates.filter(c=>!existing.has(c.receiptKey));
    });
    if(!pending)return result('unavailable');
    candidates=pending;
  }catch{return result('unavailable');}
  const out=result('complete');
  out.more=candidates.length>limit;
  for(const candidate of candidates.slice(0,limit)){
    try{
      if(deps.enabled()!==true){out.status='partial';out.more=true;break;}
    }catch{out.status='partial';out.more=true;break;}
    // B/C reacquires live canonical locks and replans exactly; even concurrent
    // workers can only reserve a receipt and generic inbox row together.
    const outcome=await storeFleetLeaseReminder(db,candidate,deps.authority);
    out.examined++;
    out[outcome]++;
    if(outcome==='unavailable'){
      // Do not repeatedly hammer a failed store or silently mark it delivered.
      out.status='partial';out.more=true;break;
    }
    if(outcome==='stale')out.status='partial';
  }
  if(out.more)out.status='partial';
  return out;
}
