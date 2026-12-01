import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {readDisputeStaffQueue} from './ownerDisputeStaffQueue.ts';
import {readSupportStaffQueue} from './ownerSupportAssignment.ts';
import {readVerificationStaffQueue} from './ownerVerificationAssignment.ts';
import {readPaymentReviewQueue} from './ownerPaymentReviewAssignment.ts';
import {readInvoiceReviewAssignmentQueue} from './ownerInvoiceReviewAssignment.ts';
import {readDisputeSla} from './ownerDisputeSlaRead.ts';
import type {DisputeSlaPolicy} from '../domain/ownerDisputeSla.ts';

export const STAFF_SOURCES=['disputes','support','verification','paymentReview','invoiceReview'] as const;
export type StaffSource=typeof STAFF_SOURCES[number];
type Role='admin'|'moderator';
type QueueScope='mine'|'admin_queue';
export type StaffOverviewPolicy={enabled:boolean;sources:Partial<Record<StaffSource,boolean>>;disputeSla?:DisputeSlaPolicy};
type Coverage='observed'|'partial'|'unavailable';
type QueueObservation={coverage:Coverage;observedCount:number|null};
type ReaderResult={items:readonly unknown[];truncated?:boolean;sourceScanTruncated?:boolean;coverage:string};
type Reader=(scope:QueueScope)=>Promise<ReaderResult>;
const unavailable=():QueueObservation=>({coverage:'unavailable',observedCount:null});
/** A source-local count of returned rows, NOT a global queue count. Invoice
 * review is source-first and partial even if its bounded scan is not truncated. */
export function observeStaffQueue(source:StaffSource,result:ReaderResult):QueueObservation{
  if(!result||!Array.isArray(result.items)||result.items.length>30||result.coverage==='unavailable')return unavailable();
  return {coverage:source==='invoiceReview'||result.coverage==='partial'||result.truncated||result.sourceScanTruncated?'partial':'observed',
    observedCount:result.items.length};
}
export function sourcesForRole(role:Role,policy:StaffOverviewPolicy){
  if(policy.enabled!==true)return [];
  return STAFF_SOURCES.filter(s=>policy.sources[s]===true&&(role==='admin'||s==='disputes'||s==='support'||s==='verification'));
}
async function live(db:Db,actor:AuthUser,role:Role){
  if(config.sandboxInstance||db.driver!=='pg'||actor.status!=='active'||!actor.roles.includes(role))throw forbidden();
  const phones=role==='admin'?(config.adminPhones.length===1?config.adminPhones:[]):config.moderatorPhones;
  // Same protected staff allowlist as authentication, no temporary preview or
  // account pending deletion. The selected role is explicit, never elevated
  // merely because another role appears in a cached session.
  if(!phones.length||!await db.one(`select id from users where id=$1 and status='active'
    and deleted_at is null and delete_requested_at is null and admin_preview_until is null and owner_id is null
    and roles=array[$2]::text[] and phone=any($3::text[])`,[actor.id,role,phones]))throw forbidden();
}
async function observe(source:StaffSource,reader:Reader,scope:QueueScope){
  try{return observeStaffQueue(source,await reader(scope));}
  catch(e){if(e instanceof HttpError&&[401,403].includes(e.status))throw e;return unavailable();}
}
/** Internal report over existing independent readers. Each read retains its
 * own ACL/transaction and generation semantics. This is intentionally not an
 * atomic cross-source inventory. No aggregate totals, task mutation, new ACL,
 * raw evidence, IDs, financial amounts, assignment or notification delivery.
 */
export async function readStaffOverview(db:Db,actor:AuthUser,role:Role,policy:StaffOverviewPolicy){
  if(role!=='admin'&&role!=='moderator')throw bad('invalid_staff_mode');
  if(policy.enabled!==true)throw forbidden();
  await live(db,actor,role);
  const startedAt=new Date().toISOString();
  const limit=30;
  const readers:Record<StaffSource,Reader>={
    disputes:scope=>readDisputeStaffQueue(db,actor,scope,limit),
    support:scope=>readSupportStaffQueue(db,actor,scope,limit),
    verification:scope=>readVerificationStaffQueue(db,actor,scope,limit),
    paymentReview:scope=>readPaymentReviewQueue(db,actor,scope,limit),
    invoiceReview:scope=>readInvoiceReviewAssignmentQueue(db,actor,scope,limit),
  };
  const enabled=sourcesForRole(role,policy);
  const rows=[];
  for(const source of enabled){
    await live(db,actor,role);
    const mine=await observe(source,readers[source],'mine');
    const fallback=role==='admin'?await observe(source,readers[source],'admin_queue'):null;
    rows.push({source,mine,fallback});
  }
  let escalation:null|{coverage:Coverage;observedOverdue:number|null;observedEscalation:number|null;observedUnassigned:number|null;asOf:number|null}=null;
  if(role==='admin'&&enabled.includes('disputes')){
    if(!policy.disputeSla)escalation={coverage:'unavailable',observedOverdue:null,observedEscalation:null,observedUnassigned:null,asOf:null};
    else try{
      const s=await readDisputeSla(db,actor,policy.disputeSla,limit);
      escalation=s.coverage==='unavailable'?{coverage:'unavailable',observedOverdue:null,observedEscalation:null,observedUnassigned:null,asOf:null}:
        {coverage:s.coverage==='partial'?'partial':'observed',observedOverdue:s.items.filter(i=>i.overdue).length,
          observedEscalation:s.items.filter(i=>i.signals.some(x=>x.kind==='escalation')).length,
          observedUnassigned:s.items.filter(i=>i.signals.some(x=>x.kind==='unassigned')).length,asOf:s.asOf};
    }catch(e){if(e instanceof HttpError&&[401,403].includes(e.status))throw e;
      escalation={coverage:'unavailable',observedOverdue:null,observedEscalation:null,observedUnassigned:null,asOf:null};}
  }
  // Reject the whole response if the current staff identity is no longer
  // eligible. Each underlying source also rechecks live authorization.
  await live(db,actor,role);
  return {role,startedAt,finishedAt:new Date().toISOString(),coverage:'separate_source_observations' as const,
    perSourceLimit:limit,rows,escalation,atomicSnapshot:false as const,notificationsSent:false as const};
}
