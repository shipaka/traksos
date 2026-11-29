import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { maskPhones } from '../util.ts';
import { storeQualityAppealNotices } from './performerQualityNotices.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Revision={revision:number;previous_revision:number|null;state:string;actor_id:string|null;reason:string;performer_at_fault:boolean|null};
async function requirePerformer(q:Queryable,actor:AuthUser) {
  if(!uuid.test(actor.id)||actor.status!=='active'||!actor.roles.some(r=>r==='master'||r==='tow'))throw forbidden();
  if(!await q.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and roles && '{master,tow}'::text[] and admin_preview_until is null for share",[actor.id]))throw forbidden();
}

/** Internal intake only, actor comes from the authenticated session.
 * Does not clear safety restrictions, assign a reviewer, or change ranking.
 * The staff review service must independently resolve the appeal.
 */
export class PerformerQualityAppeal {
  constructor(private db:Db){}
  async submit(actor:AuthUser,causeId:string,input:{expectedRevision:number;reason:string}) {
    if(!uuid.test(causeId)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1||
       input.expectedRevision>=2147483647||typeof input.reason!=='string')throw bad('quality_invalid_appeal');
    const reason=maskPhones(input.reason.trim()).text;
    if(reason.length<10||reason.length>1000)throw bad('quality_invalid_reason');
    return this.db.tx(async q=>{
      await requirePerformer(q,actor);
      const own=await q.one<{id:string}>(
        'select id from performer_quality_causes where id=$1 and performer_id=$2 for update',[causeId,actor.id]);
      if(!own)throw notFound();
      const latest=await q.one<Revision>(
        'select revision,previous_revision,state,actor_id,reason,performer_at_fault from performer_quality_revisions where cause_id=$1 order by revision desc limit 1',[causeId]);
      if(!latest)throw conflict('quality_stale_revision');
      if(latest.state==='appealed'&&latest.previous_revision===input.expectedRevision&&
         latest.actor_id===actor.id&&latest.reason===reason)
        return {causeId,revision:latest.revision,state:'appealed' as const,replayed:true};
      if(latest.revision!==input.expectedRevision)throw conflict('quality_stale_revision');
      if(latest.state!=='confirmed'||latest.performer_at_fault!==true)throw conflict('quality_appeal_unavailable');
      const revision=latest.revision+1;
      await q.query(`insert into performer_quality_revisions(cause_id,revision,previous_revision,state,reason,actor_id)
        values($1,$2,$3,'appealed',$4,$5)`,[causeId,revision,latest.revision,reason,actor.id]);
      await storeQualityAppealNotices(q,actor.id,causeId,revision,latest.actor_id);
      return {causeId,revision,state:'appealed' as const,replayed:false};
    });
  }
}
