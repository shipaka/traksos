import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';

const CAPABILITY='external_cost_alert_summary_read';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Account={id:string;phone:string;roles:string[];status:string;owner_id:string|null;
  deleted_at:Date|null;delete_requested_at:Date|null;admin_preview_until:Date|null};
type Grant={id:string;scope_id:string;subject_id:string;issuer_id:string;capability:string;
  duration_seconds:number;reason:string;issued_at:Date;expires_at:Date;ended_at:Date|null;end_kind:string|null};
const columns='id,scope_id,subject_id,issuer_id,capability,duration_seconds,reason,issued_at,expires_at,ended_at,end_kind';
const ids=(...values:string[])=>{if(!values.every(v=>typeof v==='string'&&UUID.test(v)))throw bad('invalid_id');};
function reasonText(s:string){
  if(typeof s!=='string'||s.trim().length<10||s.trim().length>500)throw bad('invalid_reason');
  return s.trim();
}
function live(a:Account|undefined):a is Account{
  return !!a&&a.status==='active'&&!a.owner_id&&!a.deleted_at&&!a.delete_requested_at&&!a.admin_preview_until;
}
function admin(a:Account|undefined){
  return live(a)&&a.roles.includes('admin')&&!a.roles.includes('moderator')&&
    config.adminPhones.length===1&&config.adminPhones.includes(a.phone);
}
function moderator(a:Account|undefined){
  return live(a)&&a.roles.length===1&&a.roles[0]==='moderator'&&config.moderatorPhones.includes(a.phone);
}
function guard(db:Db,actor:AuthUser,role:'admin'|'moderator'){
  if(config.sandboxInstance||db.driver!=='pg'||!actor||actor.status!=='active'||!actor.roles.includes(role))throw forbidden();
  ids(actor.id);
}
async function accounts(q:Queryable,...values:string[]){
  const rows=await q.query<Account>(`select id,phone,roles,status,owner_id,deleted_at,delete_requested_at,admin_preview_until
    from users where id=any($1::uuid[]) order by id for update`,[values]);
  return new Map(rows.map(a=>[a.id,a]));
}
async function scope(q:Queryable,id:string,issuer:string){
  if(!await q.one('select id from external_expense_scopes where id=$1 and enabled for update',[id]))throw forbidden();
  if(!await q.one('select scope_id from external_expense_read_grants where scope_id=$1 and user_id=$2 and revoked_at is null for share',[id,issuer]))throw forbidden();
  if(!await q.one('select scope_id from external_expense_alert_grants where scope_id=$1 and user_id=$2 and revoked_at is null for share',[id,issuer]))throw forbidden();
}
async function audit(q:Queryable,actor:string,action:string,grant:Grant){
  await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
    [actor,action,grant.id,{scopeId:grant.scope_id,capability:CAPABILITY}]);
}
const publicGrant=(g:Grant)=>({id:g.id,scopeId:g.scope_id,subjectId:g.subject_id,capability:g.capability,
  issuedAt:g.issued_at,expiresAt:g.expires_at,endedAt:g.ended_at,endKind:g.end_kind});

/** Internal pilot only. Never widens an existing route's ACL, modifies a role,
 * creates a permanent financial grant or accepts arbitrary SQL callbacks.
 * The only result for a temporary staff member is three status counts.
 */
export class PlatformStaffTemporaryAccess {
  constructor(private db:Db){}
  async issue(actor:AuthUser,scopeId:string,subjectId:string,requestKey:string,capability:string,durationSeconds:number,reason:string){
    guard(this.db,actor,'admin');ids(scopeId,subjectId,requestKey);const why=reasonText(reason);
    if(actor.id===subjectId)throw forbidden();
    if(capability!==CAPABILITY||!Number.isSafeInteger(durationSeconds)||durationSeconds<60||durationSeconds>2592000)
      throw bad('invalid_staff_capability');
    return this.db.tx(async q=>{
      const users=await accounts(q,actor.id,subjectId);
      if(!admin(users.get(actor.id))||!moderator(users.get(subjectId)))throw forbidden();
      await scope(q,scopeId,actor.id);
      const old=await q.one<Grant>(`select ${columns} from platform_staff_temporary_grants
        where issuer_id=$1 and request_key=$2 for share`,[actor.id,requestKey]);
      if(old){
        if(old.scope_id!==scopeId||old.subject_id!==subjectId||old.capability!==capability||
          old.duration_seconds!==durationSeconds||old.reason!==why)throw conflict('staff_grant_replay_mismatch');
        return {...publicGrant(old),replayed:true};
      }
      if(await q.one(`select id from platform_staff_temporary_grants where scope_id=$1 and subject_id=$2 and capability=$3
        and ended_at is null and expires_at>clock_timestamp() limit 1`,[scopeId,subjectId,CAPABILITY]))
        throw conflict('staff_capability_already_active');
      const g=await q.one<Grant>(`with stamp as (select clock_timestamp() as at)
        insert into platform_staff_temporary_grants(scope_id,subject_id,issuer_id,request_key,capability,
          duration_seconds,reason,issued_at,expires_at)
        select $1,$2,$3,$4,$5,$6,$7,at,at+$6::integer*interval '1 second' from stamp returning ${columns}`,
        [scopeId,subjectId,actor.id,requestKey,CAPABILITY,durationSeconds,why]);
      if(!g)throw Error('Missing staff grant');
      await audit(q,actor.id,'platform.staff_temporary_issued',g);
      return {...publicGrant(g),replayed:false};
    });
  }
  async revoke(actor:AuthUser,grantId:string,reason:string){
    guard(this.db,actor,'admin');ids(grantId);const why=reasonText(reason);
    return this.db.tx(async q=>{
      const users=await accounts(q,actor.id);
      if(!admin(users.get(actor.id)))throw forbidden();
      // Issuer may revoke their historical grant even after scope disablement
      // or loss of their source grant. Revocation does not reveal source data.
      const g=await q.one<Grant>(`select ${columns} from platform_staff_temporary_grants
        where id=$1 and issuer_id=$2 for update`,[grantId,actor.id]);
      if(!g)throw notFound();
      if(g.ended_at)return {...publicGrant(g),replayed:true};
      const next=await q.one<Grant>(`update platform_staff_temporary_grants set ended_at=greatest(clock_timestamp(),issued_at),
        end_kind='revoked',ended_by=$2,end_reason=$3 where id=$1 and ended_at is null returning ${columns}`,
        [g.id,actor.id,why]);
      if(!next)throw conflict('staff_grant_changed');
      await audit(q,actor.id,'platform.staff_temporary_revoked',next);
      return {...publicGrant(next),replayed:false};
    });
  }
  /** Owner history includes only grants they issued. A target sees only their
   * own current grants; no cross-employee search or access to audit reasons.
   * Candidate rows are not reusable authorization tokens: read rechecks live
   * source grants, account policy and expiry under locks on every request.
   */
  async issueOptions(actor:AuthUser){
    guard(this.db,actor,'admin');
    return this.db.tx(async q=>{
      const users=await accounts(q,actor.id);
      if(!admin(users.get(actor.id)))throw forbidden();
      const scopes=await q.query<{id:string;accountingKey:string;serviceKey:string;currency:string}>(`
        select s.id,s.accounting_key as "accountingKey",s.service_key as "serviceKey",s.currency
        from external_expense_scopes s join external_expense_read_grants r on r.scope_id=s.id
          and r.user_id=$1 and r.revoked_at is null
        join external_expense_alert_grants a on a.scope_id=s.id and a.user_id=$1 and a.revoked_at is null
        where s.enabled order by s.accounting_key,s.service_key,s.currency,s.id limit 101`,[actor.id]);
      const staff=await q.query<{id:string;name:string|null}>(`select id,name from users where
        status='active' and deleted_at is null and delete_requested_at is null and owner_id is null
        and admin_preview_until is null and roles=array['moderator']::text[]
        and phone=any($1::text[]) and id<>$2 order by id limit 101`,[config.moderatorPhones,actor.id]);
      if(scopes.length>100||staff.length>100)return {status:'unavailable' as const,scopes:[],staff:[]};
      return {status:'available' as const,scopes,staff};
    });
  }
  async listIssued(actor:AuthUser,limit=50,after?:string){
    guard(this.db,actor,'admin');
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw bad('invalid_limit');
    if(after!==undefined)ids(after);
    return this.db.tx(async q=>{
      const users=await accounts(q,actor.id);
      if(!admin(users.get(actor.id)))throw forbidden();
      const rows=await q.query<Grant&{expired:boolean}>(`select ${columns},expires_at<=clock_timestamp() as expired
        from platform_staff_temporary_grants where issuer_id=$1
        and ($2::uuid is null or id>$2::uuid) order by id limit $3`,[actor.id,after??null,limit+1]);
      const items=rows.slice(0,limit).map(g=>({...publicGrant(g),state:g.ended_at?'ended':g.expired?'expired':'issued',
        reason:g.reason}));
      return {items,nextCursor:rows.length>limit?items[items.length-1].id:null};
    });
  }
  async listMine(actor:AuthUser,limit=50,after?:string){
    guard(this.db,actor,'moderator');
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw bad('invalid_limit');
    if(after!==undefined)ids(after);
    return this.db.tx(async q=>{
      const users=await accounts(q,actor.id);
      if(!moderator(users.get(actor.id)))throw forbidden();
      // Single statement checks live grantor, source scope, both grants and
      // protected allowlist. No source names, scope IDs or issuer identifiers.
      const rows=await q.query<{id:string;capability:string;expiresAt:Date}>(`select t.id,t.capability,t.expires_at as "expiresAt"
        from platform_staff_temporary_grants t
        join users u on u.id=t.issuer_id and u.status='active' and u.deleted_at is null
          and u.delete_requested_at is null and u.admin_preview_until is null and u.owner_id is null
          and 'admin'=any(u.roles) and not ('moderator'=any(u.roles)) and u.phone=$2
        join external_expense_scopes s on s.id=t.scope_id and s.enabled
        join external_expense_read_grants r on r.scope_id=s.id and r.user_id=u.id and r.revoked_at is null
        join external_expense_alert_grants a on a.scope_id=s.id and a.user_id=u.id and a.revoked_at is null
        where t.subject_id=$1 and t.capability=$3 and t.ended_at is null and t.issued_at<=clock_timestamp()
          and t.expires_at>clock_timestamp() and ($4::uuid is null or t.id>$4::uuid)
        order by t.id limit $5`,[actor.id,config.adminPhones.length===1?config.adminPhones[0]:null,CAPABILITY,after??null,limit+1]);
      const items=rows.slice(0,limit);
      return {items,nextCursor:rows.length>limit?items[items.length-1].id:null};
    });
  }
  async readAlertSummary(actor:AuthUser,grantId:string){
    guard(this.db,actor,'moderator');ids(grantId);
    return this.db.tx(async q=>{
      const hint=await q.one<Grant>(`select ${columns} from platform_staff_temporary_grants
        where id=$1 and subject_id=$2`,[grantId,actor.id]);
      if(!hint)throw forbidden();
      const users=await accounts(q,actor.id,hint.issuer_id);
      if(!moderator(users.get(actor.id))||!admin(users.get(hint.issuer_id)))throw forbidden();
      await scope(q,hint.scope_id,hint.issuer_id);
      const g=await q.one<Grant>(`select ${columns} from platform_staff_temporary_grants where id=$1 and subject_id=$2
        and issuer_id=$3 and scope_id=$4 and capability=$5 and ended_at is null
        and issued_at<=clock_timestamp() and expires_at>clock_timestamp() for share`,
        [grantId,actor.id,hint.issuer_id,hint.scope_id,CAPABILITY]);
      if(!g)throw forbidden();
      // Explicit allowlisted projection, no financial amount, source label,
      // counterparty, responsible person, case identifier or document.
      const result=await q.one<{open:string;acknowledged:string;resolved:string}>(`select
        count(*) filter(where state='open')::text as open,
        count(*) filter(where state='acknowledged')::text as acknowledged,
        count(*) filter(where state='resolved')::text as resolved
        from external_expense_alert_cases where scope_id=$1`,[g.scope_id]);
      if(!result||!await q.one('select id from platform_staff_temporary_grants where id=$1 and ended_at is null and expires_at>clock_timestamp()',[g.id]))
        throw forbidden();
      await audit(q,actor.id,'platform.staff_temporary_used',g);
      return {coverage:'authorized_scope_only' as const,counts:{open:result.open,acknowledged:result.acknowledged,resolved:result.resolved},
        financialDetailsIncluded:false as const};
    });
  }
}
