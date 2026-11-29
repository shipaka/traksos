import type {Db} from '../db/index.ts';
import {bad,forbidden,notFound,conflict,type AuthUser} from '../http/router.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Row={revision:number;state:'pending'|'confirmed'|'appealed'|'reversed';severity:string|null;
  performer_at_fault:boolean|null;recorded_at:Date;own_appeal_reason:string|null};
function project(r:Row){
  return {revision:r.revision,state:r.state,severity:r.severity,performerAtFault:r.performer_at_fault,
    recordedAt:r.recorded_at.toISOString(),ownAppealReason:r.own_appeal_reason};
}

/** Own-case history only. Internal staff reasons may contain confidential
 * evidence: do not expose them until a separately approved disclosure exists.
 * This view is not evidence clearance, a ranking decision or appeal authorization.
 */
export class PerformerQualityOwnDetail {
  constructor(private db:Db){}
  async read(actor:AuthUser,causeId:string,opts:{limit?:number;beforeRevision?:number}={}){
    if(!uuid.test(actor.id)||actor.status!=='active'||!actor.roles.some(r=>r==='master'||r==='tow'))throw forbidden();
    const limit=opts.limit??25,before=opts.beforeRevision;
    if(!uuid.test(causeId)||!Number.isInteger(limit)||limit<1||limit>50||
       (before!==undefined&&(!Number.isInteger(before)||before<1||before>2147483647)))throw bad('quality_invalid_history');
    return this.db.tx(async q=>{
      if(!await q.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null and roles && '{master,tow}'::text[] for share",[actor.id]))throw forbidden();
      const cause=await q.one<{occurred_at:Date}>(
        'select occurred_at from performer_quality_causes where id=$1 and performer_id=$2 for share',[causeId,actor.id]);
      if(!cause)throw notFound();
      // The cause lock serializes with review/appeal writers. Keep staff text out of the SQL projection.
      const projection="revision,state,severity,performer_at_fault,recorded_at,case when state='appealed' and actor_id=$2 then reason else null end as own_appeal_reason";
      const current=await q.one<Row>("select "+projection+" from performer_quality_revisions where cause_id=$1 order by revision desc limit 1",[causeId,actor.id]);
      if(!current)throw conflict('quality_history_unavailable');
      const rows=await q.query<Row>("select "+projection+" from performer_quality_revisions where cause_id=$1 and ($3::int is null or revision<$3) order by revision desc limit $4",[causeId,actor.id,before??null,limit+1]);
      const page=rows.slice(0,limit);
      return {causeId,occurredAt:cause.occurred_at.toISOString(),current:project(current),
        appealMayBeAvailable:current.state==='confirmed'&&current.performer_at_fault===true,
        explanationAvailable:false as const,history:page.map(project),
        nextBeforeRevision:rows.length>limit?page[page.length-1]!.revision:null};
    });
  }
}
