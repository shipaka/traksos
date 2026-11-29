import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {maskPhones} from '../util.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type SourceRef={kind:'dispute'|'warranty';id:string};
type Source={performer_id:string|null;root_order_id:string;party:boolean;valid:boolean};
async function requireStaff(q:Queryable,a:AuthUser){
  if(!uuid.test(a.id)||a.status!=='active'||!a.roles.some(r=>r==='admin'||r==='moderator'))throw forbidden();
  if(!await q.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and roles && '{admin,moderator}'::text[] and admin_preview_until is null for share",[a.id]))throw forbidden();
}

/** Staff-only registration of a pending investigation, never a finding of fault.
 * Conservative initial policy: one investigation per performer/root order.
 * Separate defects and later additions require explicit adjudication workflow.
 */
export class PerformerQualityIntake {
  constructor(private db:Db){}
  async create(actor:AuthUser,input:{sources:readonly SourceRef[];occurredAtMs:number;reason:string}){
    if(!Array.isArray(input.sources)||input.sources.length<1||input.sources.length>20||
      !Number.isSafeInteger(input.occurredAtMs)||input.occurredAtMs<0||input.occurredAtMs>253402300799999||
      typeof input.reason!=='string')throw bad('quality_invalid_intake');
    const reason=maskPhones(input.reason.trim()).text;
    if(reason.length<10||reason.length>1000)throw bad('quality_invalid_reason');
    if(input.sources.some(s=>!s||!['dispute','warranty'].includes(s.kind)||typeof s.id!=='string'||!uuid.test(s.id)))
      throw bad('quality_invalid_source');
    const refs=input.sources.map(s=>({kind:s.kind,id:s.id.toLowerCase()})).sort((a,b)=>
      (a.kind+':'+a.id).localeCompare(b.kind+':'+b.id));
    const keys=refs.map(s=>s.kind+':'+s.id);
    if(new Set(keys).size!==keys.length)throw bad('quality_duplicate_source');
    return this.db.tx(async q=>{
      await requireStaff(q,actor);
      const sources:Source[]=[];
      for(const s of refs){
        const row=await q.one<Source>(s.kind==='dispute'?
          `select o.performer_id,coalesce(o.case_root_id,o.id) as root_order_id,
            coalesce(m.kind='dispute' and m.target_id=o.performer_id,false) as valid,
            coalesce(m.opened_by=$2 or m.target_id=$2 or o.client_id=$2 or o.created_by=$2,false) as party
           from mod_cases m join orders o on o.id=m.order_id where m.id=$1 for share of m,o`:
          `select w.performer_id,w.case_root_id as root_order_id,
            coalesce(w.performer_id=o.performer_id and w.case_root_id=coalesce(o.case_root_id,o.id),false) as valid,
            coalesce(w.client_id=$2 or w.filed_by=$2 or w.performer_id=$2 or o.client_id=$2 or o.created_by=$2,false) as party
           from warranty_claims w join orders o on o.id=w.order_id where w.id=$1 for share of w,o`,[s.id,actor.id]);
        if(!row)throw notFound();
        if(row.party||row.performer_id===actor.id)throw forbidden('Свой случай регистрирует другой сотрудник');
        if(!row.valid||!row.performer_id)throw conflict('quality_source_mismatch');
        sources.push(row);
      }
      const first=sources[0]!;
      if(sources.some(s=>s.performer_id!==first.performer_id||s.root_order_id!==first.root_order_id))
        throw conflict('quality_source_mismatch');
      const root=await q.one<{valid:boolean;party:boolean}>(
        `select ($2::timestamptz>=created_at and $2::timestamptz<=now()) as valid,
         coalesce(client_id=$3 or created_by=$3 or performer_id=$3,false) as party
         from orders where id=$1 for share`,[first.root_order_id,new Date(input.occurredAtMs),actor.id]);
      if(!root||!root.valid)throw bad('quality_invalid_occurrence');
      if(root.party)throw forbidden('Свой случай регистрирует другой сотрудник');
      // All intake writers use the same transaction lock for this performer/root.
      // Source uniqueness also protects against cross-root reuse.
      await q.query('select pg_advisory_xact_lock(hashtext($1))',
        ['quality-intake:'+first.performer_id+':'+first.root_order_id]);
      const existing=await q.query<{id:string;occurred_at:Date;reason:string;actor_id:string|null;revision:number}>(
        `select c.id,c.occurred_at,r.reason,r.actor_id,
          (select max(revision) from performer_quality_revisions where cause_id=c.id) as revision
         from performer_quality_causes c join performer_quality_revisions r on r.cause_id=c.id and r.revision=1
         where c.performer_id=$1 and c.root_order_id=$2 limit 2`,[first.performer_id,first.root_order_id]);
      if(existing.length){
        const e=existing[0]!;
        const links=await q.query<{key:string}>(
          `select case when dispute_id is not null then 'dispute:'||dispute_id::text
             else 'warranty:'||warranty_claim_id::text end as key
           from performer_quality_source_links where cause_id=$1`,[e.id]);
        if(existing.length===1&&e.actor_id===actor.id&&e.reason===reason&&
          e.occurred_at.getTime()===input.occurredAtMs&&
          JSON.stringify(links.map(l=>l.key).sort())===JSON.stringify([...keys].sort()))
          return {causeId:e.id,revision:e.revision,replayed:true};
        throw conflict('quality_root_already_registered');
      }
      const cause=await q.one<{id:string}>(
        'insert into performer_quality_causes(performer_id,root_order_id,occurred_at) values ($1,$2,$3) returning id',
        [first.performer_id,first.root_order_id,new Date(input.occurredAtMs)]);
      if(!cause)throw new Error('quality intake insert failed');
      for(const s of refs)await q.query(
        'insert into performer_quality_source_links(cause_id,dispute_id,warranty_claim_id) values ($1,$2,$3)',
        [cause.id,s.kind==='dispute'?s.id:null,s.kind==='warranty'?s.id:null]);
      await q.query("insert into performer_quality_revisions(cause_id,revision,state,reason,actor_id) values ($1,1,'pending',$2,$3)",[cause.id,reason,actor.id]);
      return {causeId:cause.id,revision:1,replayed:false};
    });
  }
}
