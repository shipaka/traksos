import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { maskPhones } from '../util.ts';
import { storeQualityAppealNotices, storeQualityDecisionNotice } from './performerQualityNotices.ts';

type State = 'pending'|'confirmed'|'appealed'|'reversed';
type Severity = 'ordinary'|'serious'|'safety';
type Revision = {revision:number;state:State;actor_id:string|null};
type Cause = {performer_id:string|null;root_order_id:string|null};
type Source = {performer_id:string|null;root_order_id:string|null;final:boolean;party:boolean;link_id:string;fingerprint:string};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireStaff(q:Queryable,actor:AuthUser) {
  if (!uuid.test(actor.id)||actor.status!=='active'||!actor.roles.some(r=>r==='admin'||r==='moderator')) throw forbidden();
  if (!await q.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and roles && '{admin,moderator}'::text[] and admin_preview_until is null for share",[actor.id])) throw forbidden();
}

async function linkedSources(q:Queryable,causeId:string,actorId:string|null) {
  const links=await q.query<{id:string}>(
    'select id from performer_quality_source_links where cause_id=$1 order by id limit 201 for share',[causeId]);
  if(links.length>200)throw conflict('quality_source_limit');
  const disputes=await q.query<Source>(
    `select l.id::text as link_id, encode(digest(to_jsonb(m)::text,'sha256'),'hex') as fingerprint,
       o.performer_id,coalesce(o.case_root_id,o.id) as root_order_id,
       (m.kind='dispute' and m.target_id=o.performer_id and m.status='resolved' and m.decision is not null and m.decided_at is not null and m.decided_by is not null) as final,
       coalesce(m.opened_by=$2 or m.target_id=$2 or o.client_id=$2 or o.created_by=$2,false) as party
     from performer_quality_source_links l join mod_cases m on m.id=l.dispute_id
       join orders o on o.id=m.order_id where l.cause_id=$1 order by l.id for share of l,m,o`,[causeId,actorId]);
  const warranties=await q.query<Source>(
    `select l.id::text as link_id, encode(digest(jsonb_build_array(to_jsonb(w),
       (select max(e.id) from warranty_claim_events e where e.claim_id=w.id))::text,'sha256'),'hex') as fingerprint,
       w.performer_id,w.case_root_id as root_order_id,
       (w.performer_id=o.performer_id and w.case_root_id=coalesce(o.case_root_id,o.id) and w.status='decision_recorded' and w.decision is not null and w.decided_at is not null and w.decided_by is not null) as final,
       coalesce(w.client_id=$2 or w.filed_by=$2 or w.performer_id=$2 or o.client_id=$2 or o.created_by=$2,false) as party
     from performer_quality_source_links l join warranty_claims w on w.id=l.warranty_claim_id
       join orders o on o.id=w.order_id where l.cause_id=$1 order by l.id for share of l,w,o`,[causeId,actorId]);
  return {count:links.length,rows:[...disputes,...warranties]};
}

function evidenceVersion(cause:Cause,sources:Awaited<ReturnType<typeof linkedSources>>):string|null {
  if(!cause.performer_id||!cause.root_order_id||!sources.count||sources.rows.length!==sources.count||
     sources.rows.some(s=>s.final!==true||s.performer_id!==cause.performer_id||s.root_order_id!==cause.root_order_id))return null;
  const links=sources.rows.map(s=>[s.link_id,s.fingerprint]).sort((a,b)=>a[0]!.localeCompare(b[0]!));
  return createHash('sha256').update(JSON.stringify([cause.performer_id,cause.root_order_id,links])).digest('hex');
}

/** Internal caller must supply its own transaction. */
export async function readQualityConfirmationFreshness(q:Queryable,causeId:string):Promise<'current'|'stale'|'not_confirmed'> {
  if(!uuid.test(causeId))throw bad('quality_invalid_review');
  const cause=await q.one<Cause>('select performer_id,root_order_id from performer_quality_causes where id=$1 for share',[causeId]);
  if(!cause)throw notFound();
  const latest=await q.one<{state:State;evidence_version:string|null}>(
    'select state,evidence_version from performer_quality_revisions where cause_id=$1 order by revision desc limit 1',[causeId]);
  if(latest?.state!=='confirmed')return 'not_confirmed';
  if(!latest.evidence_version)return 'stale';
  const current=evidenceVersion(cause,await linkedSources(q,causeId,null));
  return current===latest.evidence_version?'current':'stale';
}

/** Internal staff writer only. Future source-link writers must use the same
 * cause lock. A confirmation is not a financial action or ranking sanction.
 * Fingerprints cover linked case rows and warranty event watermark only;
 * chat, photos, external evidence and observation completeness are not covered.
 */
export class PerformerQualityReview {
  constructor(private db:Db){}
  // Internal only: a current fingerprint is not proof of fault, coverage or eligibility.
  async confirmationFreshness(causeId:string):Promise<'current'|'stale'|'not_confirmed'> {
    return this.db.tx(q=>readQualityConfirmationFreshness(q,causeId));
  }
  async append(actor:AuthUser,causeId:string,input:{
    expectedRevision:number;state:'confirmed'|'appealed'|'reversed';
    severity?:Severity;performerAtFault?:boolean;reason:string;
  }) {
    if(!uuid.test(causeId)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1||
       input.expectedRevision>=2147483647||!['confirmed','appealed','reversed'].includes(input.state)||
       typeof input.reason!=='string')throw bad('quality_invalid_review');
    const reason=maskPhones(input.reason.trim()).text;
    if(reason.length<10||reason.length>1000)throw bad('quality_invalid_reason');
    const confirmation=input.state==='confirmed';
    if(confirmation ? (!['ordinary','serious','safety'].includes(input.severity??'')||typeof input.performerAtFault!=='boolean')
        : (input.severity!==undefined||input.performerAtFault!==undefined))throw bad('quality_invalid_classification');
    return this.db.tx(async q=>{
      await requireStaff(q,actor);
      const cause=await q.one<Cause>('select performer_id,root_order_id from performer_quality_causes where id=$1 for update',[causeId]);
      if(!cause)throw notFound();
      if(cause.performer_id===actor.id)throw forbidden('Свой случай решает другой сотрудник');
      const previous=await q.one<Revision>(
        'select revision,state,actor_id from performer_quality_revisions where cause_id=$1 order by revision desc limit 1',[causeId]);
      if(!previous||previous.revision!==input.expectedRevision)throw conflict('quality_stale_revision');
      const allowed:Record<State,State[]>={pending:['confirmed','reversed'],confirmed:['appealed','reversed'],appealed:['confirmed','reversed'],reversed:[]};
      if(!allowed[previous.state].includes(input.state))throw conflict('quality_invalid_transition');
      if(previous.state==='appealed'){
        const prior=await q.one<{actor_id:string|null}>(
          "select actor_id from performer_quality_revisions where cause_id=$1 and state='confirmed' order by revision desc limit 1",[causeId]);
        if(!prior?.actor_id||prior.actor_id===actor.id)throw forbidden('Обжалование рассматривает независимый сотрудник');
      }
      const sources=await linkedSources(q,causeId,actor.id);
      if(sources.rows.some(s=>s.party))throw forbidden('Свой случай решает другой сотрудник');
      const version=confirmation?evidenceVersion(cause,sources):null;
      if(confirmation&&!version)throw conflict('quality_evidence_unresolved');
      const revision=previous.revision+1;
      await q.query(`insert into performer_quality_revisions(cause_id,revision,previous_revision,state,severity,performer_at_fault,reason,actor_id,evidence_version)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[causeId,revision,previous.revision,input.state,
        confirmation?input.severity:null,confirmation?input.performerAtFault:null,reason,actor.id,version]);
      if(input.state==='appealed') {
        if(cause.performer_id)await storeQualityAppealNotices(q,cause.performer_id,causeId,revision,previous.actor_id);
      } else await storeQualityDecisionNotice(q,cause.performer_id,causeId,revision,input.state);
      return {causeId,revision,state:input.state};
    });
  }
}
