import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, type AuthUser } from '../http/router.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const timestamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
// Date.parse normalizes some impossible calendar dates. Compare the canonical
// millisecond prefix without discarding the original microseconds for PostgreSQL.
function validRecordedAt(value:string):boolean {
  if(!timestamp.test(value)||value.startsWith('0000-'))return false;
  const parsed=new Date(value);
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,23)===value.slice(0,23);
}
export type QualityAppealCursor={recordedAt:string;causeId:string};
type QueueRow={
  cause_id:string; performer_id:string|null; revision:number;
  recorded_at:string; appeal_actor_id:string|null; confirmed_revision:number|null;
  confirmed_by:string|null; severity:string|null; performer_at_fault:boolean|null;
};
async function requireStaff(q:Queryable,actor:AuthUser) {
  if(!uuid.test(actor.id)||actor.status!=='active'||!actor.roles.some(r=>r==='admin'||r==='moderator'))throw forbidden();
  if(!await q.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and roles && '{admin,moderator}'::text[] and admin_preview_until is null for share",[actor.id]))throw forbidden();
}

/** Internal queue. Not a decision authorization, evidence clearance or frozen export.
 * Each page is a fresh snapshot; records may disappear after a review.
 * Exact microsecond cursor avoids skipping cases sharing a millisecond.
 */
export class PerformerQualityAppealQueue {
  constructor(private db:Db){}
  async list(actor:AuthUser,opts:{limit?:number;after?:QualityAppealCursor}={}) {
    const limit=opts.limit??50, after=opts.after;
    if(!Number.isInteger(limit)||limit<1||limit>200||
      (after!==undefined&&(!after||!uuid.test(after.causeId)||typeof after.recordedAt!=='string'||
      !validRecordedAt(after.recordedAt))))throw bad('quality_invalid_queue_filter');
    return this.db.tx(async q=>{
      await requireStaff(q,actor);
      const rows=await q.query<QueueRow>(
        `select c.id as cause_id,c.performer_id,r.revision,r.actor_id as appeal_actor_id,
          to_char(r.recorded_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as recorded_at,
          p.revision as confirmed_revision,p.actor_id as confirmed_by,p.severity,p.performer_at_fault
        from performer_quality_causes c
        join lateral (select revision,state,actor_id,recorded_at
          from performer_quality_revisions where cause_id=c.id order by revision desc limit 1) r on true
        left join lateral (select revision,actor_id,severity,performer_at_fault
          from performer_quality_revisions where cause_id=c.id and revision<r.revision
            and state='confirmed' order by revision desc limit 1) p on true
        where r.state='appealed' and ($1::timestamptz is null or (r.recorded_at,c.id)>($1::timestamptz,$2::uuid))
        order by r.recorded_at,c.id limit $3`,
        [after?.recordedAt??null,after?.causeId??null,limit+1]);
      const items=rows.slice(0,limit).map(r=>({
        causeId:r.cause_id,performerId:r.performer_id,revision:r.revision,recordedAt:r.recorded_at,
        appealOrigin:!r.appeal_actor_id?'unknown':r.appeal_actor_id===r.performer_id?'performer':'other',
        previousConfirmation:r.confirmed_revision===null?null:{
          revision:r.confirmed_revision,severity:r.severity,performerAtFault:r.performer_at_fault},
        independentReviewerPossible:!!r.confirmed_by&&r.confirmed_by!==actor.id&&
          !!r.performer_id&&r.performer_id!==actor.id,
      }));
      const last=items[items.length-1];
      return {items,nextCursor:rows.length>limit&&last?{recordedAt:last.recordedAt,causeId:last.causeId}:null};
    });
  }
}
