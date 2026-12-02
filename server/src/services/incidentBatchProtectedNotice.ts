import type {Queryable} from '../db/index.ts';
import type {BatchJournalIdentity} from './incidentRecoveryBatchJournal.ts';
import type {IncidentRecoveryTriageIdentity,IncidentRecoveryTriageRef} from './incidentRecoveryTriage.ts';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const time=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=253402300799999;
const interval=(v:number)=>Number.isSafeInteger(v)&&v>=60000&&v<=604800000;
/** Internal Q-only writer on the already locked item transaction. Never
 * fall back to direct audit or inbox INSERT on denial or lost acknowledgement. */
export async function persistProtectedBatchNoticeLocked(q:Queryable,g:BatchJournalIdentity,requestId:string,
 i:IncidentRecoveryTriageIdentity,r:IncidentRecoveryTriageRef,level:'overdue'|'critical',recipient:string,
 due:number,review:number,critical:number):Promise<'notified'|'already_notified'|'unavailable'>{
 if(!uuid.test(g.actorId)||!uuid.test(g.epoch)||!/^[a-f0-9]{64}$/.test(g.sessionHash)||
   i.actorId!==g.actorId||i.sessionHash!==g.sessionHash||recipient!==g.actorId||
   !uuid.test(requestId)||!uuid.test(r.correlationId)||!uuid.test(r.attemptEventId)||
   r.correlationId===r.attemptEventId||!time(r.consumedAtMs)||!time(due)||due<=r.consumedAtMs||
   !interval(review)||!interval(critical)||(level!=='overdue'&&level!=='critical'))return 'unavailable';
 const rows=await q.query<{status:string}>(`select status from incident_batch_control.write_batch_notice(
   $1::uuid,$2::text,$3::uuid,$4::uuid,$5::uuid,$6::uuid,$7::bigint,$8::text,$9::bigint,$10::bigint,$11::bigint)`,
   [g.actorId,g.sessionHash,g.epoch,requestId,r.correlationId,r.attemptEventId,r.consumedAtMs,level,due,review,critical]);
 if(rows.length===0)return 'unavailable';
 const status=rows[0]?.status;
 if(rows.length!==1||(status!=='notified'&&status!=='already_notified'))throw Error('incident_batch_notice_ack');
 return status;
}
