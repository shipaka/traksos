import type {Db} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import {projectOwnerAttention,type AttentionRecord,type AttentionSnapshot} from '../domain/ownerAttention.ts';

const MAX_ROWS=200;
// Presentation mapping only: existing moderation queue sorts ascending numeric priority.
// Do not invent a critical flag or a deadline when the underlying case has none.
const priorities:Readonly<Record<number,AttentionRecord['priority']>>={1:'high',2:'normal',3:'low'};
type DisputeRow={id:string|null;priority:number|null;created_at:Date|null;observed_at:Date};

/** Server-only adapter. actor must be the authenticated request identity.
 * Reads the existing moderation register, never copies case text or writes state.
 * The snapshot is intentionally limited to open dispute cases, not appeals/reviews.
 */
export async function readOwnerDisputes(db:Db,actor:AuthUser){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  return db.tx(async q=>{
    const live=await q.one<{id:string}>(
      "select id from users where id=$1 and status='active' and deleted_at is null"+
      " and 'admin'=any(roles) and (admin_preview_until is null or admin_preview_until>now()) for share",[actor.id]);
    if(!live)throw forbidden();
    // LEFT JOIN keeps the database snapshot timestamp even for an empty queue.
    const rows=await q.query<DisputeRow>(`
      select c.id,c.priority,c.created_at,statement_timestamp() as observed_at
      from (select 1) anchor left join lateral (
        select id,priority,created_at from mod_cases
        where kind='dispute' and status='open'
        order by priority,created_at,id limit $1
      ) c on true
      order by c.priority,c.created_at,c.id`,[MAX_ROWS+1]);
    const asOf=new Date(rows[0]!.observed_at).getTime();
    const cases=rows.filter(r=>r.id!==null);
    const records:AttentionRecord[]=[];
    let coverage:AttentionSnapshot['coverage']=cases.length>MAX_ROWS?'partial':'complete';
    for(const r of cases.slice(0,MAX_ROWS)){
      const priority=r.priority===null?undefined:priorities[r.priority];
      const appearedAt=r.created_at===null?NaN:new Date(r.created_at).getTime();
      if(!priority||!Number.isFinite(appearedAt)||appearedAt>asOf){coverage='partial';continue;}
      // updatedAt is the revision of this observed projection, not a claim
      // about when a moderator last changed the case. No cross-snapshot merge.
      records.push({id:r.id!,state:'open',priority,appearedAt,updatedAt:asOf,dueAt:null});
    }
    return projectOwnerAttention([{source:'disputes',coverage,records}],asOf);
  });
}
