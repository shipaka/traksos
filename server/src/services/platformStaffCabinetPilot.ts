import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound} from '../http/router.ts';
import {requireStaffSession,reserveStaffInviteAttempt,type StaffSessionActor} from './platformStaffSession.ts';
import {config} from '../config.ts';
import {normalizePhone} from '../util.ts';
import {readStaffLedger} from './platformStaffLedger.ts';
import {readStaffLedgerDaily,parseStaffLedgerWindow,type StaffLedgerWindow} from './platformStaffLedgerDaily.ts';
import {isStaffRole,type StaffDirectoryQuery,type StaffRole} from '../domain/platformStaffDirectoryQuery.ts';
import {projectStaffHistory,staffHistoryActions,staffHistoryLimit,type StaffHistoryAssignment,type StaffHistoryAuditRow} from '../domain/platformStaffHistory.ts';

export type PlatformStaffRole=StaffRole;
import {activeStaffAccount,eligibleStaffEmployee,staffEligibilitySql,staffEligibilityParams,type StaffAccount} from '../domain/platformStaffEligibility.ts';
type Account=StaffAccount;
type Assignment={id:string;subject_id:string;issuer_id:string;staff_role:PlatformStaffRole;accepted_at:Date|null;ended_at:Date|null;expires_at:Date;expired:boolean};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const valid=(...ids:string[])=>{if(!ids.every(x=>typeof x==='string'&&uuid.test(x)))throw bad('invalid_id');};
const active=activeStaffAccount;
const owner=(a:Account|undefined)=>active(a)&&a.roles.includes('admin')&&!a.roles.includes('moderator')&&config.adminPhones.length===1&&config.adminPhones[0]===a.phone&&a.phone!==config.insurerPrimaryPhone;
const employee=(a:Account|undefined):a is Account=>eligibleStaffEmployee(a,config);
async function accounts(q:Queryable,...ids:string[]){
  const rows=await q.query<Account>('select id,phone,name,roles,status,owner_id,deleted_at,delete_requested_at,admin_preview_until from users where id=any($1::uuid[]) order by id for update',[ids]);
  return new Map(rows.map(a=>[a.id,a]));
}
async function audit(q:Queryable,actor:string,action:string,a:Assignment){
  await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[actor,action,a.id,{role:a.staff_role,subjectId:a.subject_id}]);
}
const columns='id,subject_id,issuer_id,staff_role,accepted_at,ended_at,expires_at,expires_at<=clock_timestamp() as expired';
const view=(a:Assignment)=>({id:a.id,role:a.staff_role,state:a.ended_at?'ended':a.accepted_at?'active':a.expired?'expired':'invited',expiresAt:a.expires_at});
export class PlatformStaffCabinetPilot {
  constructor(private db:Db){}
  async discover(actor:StaffSessionActor){
    return this.db.tx(async q=>{
      const a=(await accounts(q,actor.id)).get(actor.id);
      await requireStaffSession(q,actor);
      if(owner(a))return {enabled:true,canManage:true,assignments:[]};
      if(!employee(a))return {enabled:true,canManage:false,assignments:[]};
      const items=await q.query<Assignment>(`select s.id,s.subject_id,s.issuer_id,s.staff_role,s.accepted_at,s.ended_at,s.expires_at,s.expires_at<=clock_timestamp() as expired
        from platform_staff_cabinet_assignments s join users u on u.id=s.issuer_id
        where s.subject_id=$1 and s.ended_at is null and (s.accepted_at is not null or s.expires_at>clock_timestamp())
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null and u.owner_id is null
        and 'admin'=any(u.roles) and not ('moderator'=any(u.roles)) and u.phone=$2`,[actor.id,config.adminPhones.length===1&&config.adminPhones[0]!==config.insurerPrimaryPhone?config.adminPhones[0]:null]);
      return {enabled:true,canManage:false,assignments:items.map(view)};
    });
  }
  async list(actor:StaffSessionActor,filter:StaffDirectoryQuery){
    return this.db.tx(async q=>{
      if(!owner((await accounts(q,actor.id)).get(actor.id)))throw forbidden();
      await requireStaffSession(q,actor);
      // A cursor is an opaque row ID, never a global offset or another issuer's row.
      // An ended cursor remains usable so a concurrent revocation does not break paging.
      if(filter.cursor&&!await q.one('select id from platform_staff_cabinet_assignments where id=$1 and issuer_id=$2',[filter.cursor,actor.id]))
        throw bad('invalid_staff_cursor','Обновите список сотрудников');
      const eligible=staffEligibilitySql(6,7);
      const items=await q.query<Assignment&{name:string|null;invited_at:Date;eligible:boolean}>(`select s.id,s.subject_id,s.issuer_id,s.staff_role,s.accepted_at,s.ended_at,s.expires_at,
        s.expires_at<=statement_timestamp() as expired,u.name,s.invited_at,${eligible} as eligible
        from platform_staff_cabinet_assignments s join users u on u.id=s.subject_id
        where s.issuer_id=$1
        and ($2::text is null or s.staff_role=$2)
        and (case $3::text
          when 'current' then s.ended_at is null
          when 'active' then s.ended_at is null and s.accepted_at is not null
          when 'blocked' then s.ended_at is null and s.accepted_at is not null and not (${eligible})
          when 'invited' then s.ended_at is null and s.accepted_at is null and s.expires_at>statement_timestamp()
          when 'expired' then s.ended_at is null and s.accepted_at is null and s.expires_at<=statement_timestamp()
          when 'ended' then s.ended_at is not null else false end)
        and ($4::uuid is null or (s.invited_at,s.id)<(select c.invited_at,c.id from platform_staff_cabinet_assignments c where c.id=$4 and c.issuer_id=$1))
        order by s.invited_at desc,s.id desc limit $5`,[actor.id,filter.role,filter.state,filter.cursor,filter.limit+1,...staffEligibilityParams(config)]);
      const page=items.slice(0,filter.limit);
      return {items:page.map(a=>({...view(a),name:a.name??'Сотрудник',invitedAt:a.invited_at,acceptedAt:a.accepted_at,endedAt:a.ended_at,access:a.ended_at||!a.accepted_at?'not_applicable':a.eligible?'eligible':'blocked'})),
        nextCursor:items.length>filter.limit?page[page.length-1].id:null};
    });
  }
  async ownerOverview(actor:StaffSessionActor){
    return this.db.tx(async q=>{
      if(!owner((await accounts(q,actor.id)).get(actor.id)))throw forbidden();
      await requireStaffSession(q,actor);
      // One snapshot of the actual registry, independent of directory paging.
      // Accepted appointments are not a claim that the account is still eligible.
      const eligible=staffEligibilitySql(2,3);
      const rows=await q.query<{role:StaffRole;active:string;blocked:string;invited:string;expired:string;ended:string}>(`select r.role,
        count(s.id) filter(where s.ended_at is null and s.accepted_at is not null)::text as active,
        count(s.id) filter(where s.ended_at is null and s.accepted_at is not null and not (${eligible}))::text as blocked,
        count(s.id) filter(where s.ended_at is null and s.accepted_at is null and s.expires_at>statement_timestamp())::text as invited,
        count(s.id) filter(where s.ended_at is null and s.accepted_at is null and s.expires_at<=statement_timestamp())::text as expired,
        count(s.id) filter(where s.ended_at is not null)::text as ended
        from (values ('accountant'),('analyst'),('advertiser')) r(role)
        left join platform_staff_cabinet_assignments s on s.issuer_id=$1 and s.staff_role=r.role
        left join users u on u.id=s.subject_id
        group by r.role order by r.role`,[actor.id,...staffEligibilityParams(config)]);
      return {roles:rows};
    });
  }
  async ownerHistory(actor:StaffSessionActor,id:string){
    valid(id,actor.id);
    return this.db.tx(async q=>{
      if(!owner((await accounts(q,actor.id)).get(actor.id)))throw forbidden();
      await requireStaffSession(q,actor);
      // No foreign issuer or personal self-history grant. An ended appointment
      // remains readable only to the same currently authorized owner.
      const row=await q.one<StaffHistoryAssignment>(`select id,issuer_id,subject_id,staff_role,accepted_at,ended_at,ended_by
        from platform_staff_cabinet_assignments where id=$1 and issuer_id=$2 for update`,[id,actor.id]);
      if(!row)throw notFound();
      const events=await q.query<StaffHistoryAuditRow>(`select action,actor_id,data->>'role' as role,
        data->>'subjectId' as subject_id,created_at from audit_log
        where target=$1 and action=any($2::text[]) order by id limit $3`,[row.id,[...staffHistoryActions],staffHistoryLimit+1]);
      return projectStaffHistory(row,events);
    });
  }
  async invite(actor:StaffSessionActor,phoneInput:string,role:PlatformStaffRole){
    const phone=/^[+0-9() .-]{7,30}$/.test(phoneInput)?normalizePhone(phoneInput):null;
    if(!phone||!isStaffRole(role))throw bad('invalid_staff_invitation');
    // Persist admission even if lookup, eligibility or mutation subsequently fails.
    await this.db.tx(async q=>{
      if(!owner((await accounts(q,actor.id)).get(actor.id)))throw forbidden();
      await requireStaffSession(q,actor);
      await reserveStaffInviteAttempt(q,actor.id);
    });
    return this.db.tx(async q=>{
      // Check owner before searching a personal account.
      const ownerHint=await q.one<Account>('select id,phone,name,roles,status,owner_id,deleted_at,delete_requested_at,admin_preview_until from users where id=$1',[actor.id]);
      if(!owner(ownerHint??undefined))throw forbidden();
      const target=await q.one<{id:string}>('select id from users where phone=$1',[phone]);
      if(!target||target.id===actor.id)throw bad('invitation_unavailable','Приглашение недоступно');
      const u=await accounts(q,actor.id,target.id);
      if(!owner(u.get(actor.id)))throw forbidden();
      await requireStaffSession(q,actor);
      const recipient=u.get(target.id);
      if(!employee(recipient)||recipient.phone!==phone)throw bad('invitation_unavailable','Приглашение недоступно');
      // Close an expired pending invitation, never revoke accepted employment.
      const expired=await q.query<Assignment>(`update platform_staff_cabinet_assignments set ended_at=clock_timestamp(),ended_by=$2
        where subject_id=$1 and issuer_id=$2 and ended_at is null and accepted_at is null and expires_at<=clock_timestamp() returning ${columns}`,[target.id,actor.id]);
      for(const row of expired)await audit(q,actor.id,'platform.staff_invitation_expired',row);
      if(await q.one('select id from platform_staff_cabinet_assignments where subject_id=$1 and ended_at is null',[target.id]))throw conflict('staff_assignment_exists');
      const row=await q.one<Assignment>(`with stamp as (select clock_timestamp() as t)
        insert into platform_staff_cabinet_assignments(subject_id,issuer_id,staff_role,invited_at,expires_at)
        select $1,$2,$3,t,t+interval '1 hour' from stamp returning ${columns}`,[target.id,actor.id,role]);
      if(!row)throw Error('staff assignment missing');
      await audit(q,actor.id,'platform.staff_invited',row);
      return {assignment:view(row),recipientId:target.id};
    });
  }
  private async locked(q:Queryable,actor:StaffSessionActor,id:string){
    valid(id,actor.id);
    const hint=await q.one<Assignment>(`select ${columns} from platform_staff_cabinet_assignments where id=$1 and (subject_id=$2 or issuer_id=$2)`,[id,actor.id]);
    if(!hint)throw notFound();
    const u=await accounts(q,hint.subject_id,hint.issuer_id);
    await requireStaffSession(q,actor);
    const row=await q.one<Assignment>(`select ${columns} from platform_staff_cabinet_assignments where id=$1 for update`,[id]);
    if(!row||row.subject_id!==hint.subject_id||row.issuer_id!==hint.issuer_id)throw notFound();
    return {row,u};
  }
  async accept(actor:StaffSessionActor,id:string){
    return this.db.tx(async q=>{
      const {row,u}=await this.locked(q,actor,id);
      if(row.subject_id!==actor.id||!employee(u.get(actor.id))||!owner(u.get(row.issuer_id)))throw forbidden();
      if(row.ended_at)throw conflict('staff_assignment_ended');
      if(row.accepted_at)return {assignment:view(row),recipientId:row.issuer_id};
      const next=await q.one<Assignment>(`with stamp as (select clock_timestamp() as t)
        update platform_staff_cabinet_assignments set accepted_at=stamp.t from stamp
        where id=$1 and accepted_at is null and ended_at is null and expires_at>stamp.t returning ${columns}`,[id]);
      if(!next)throw conflict('staff_invitation_expired');
      await audit(q,actor.id,'platform.staff_accepted',next);
      return {assignment:view(next),recipientId:row.issuer_id};
    });
  }
  async end(actor:StaffSessionActor,id:string){
    return this.db.tx(async q=>{
      const {row,u}=await this.locked(q,actor,id);
      if(!(row.issuer_id===actor.id&&owner(u.get(actor.id)))&&!(row.subject_id===actor.id&&employee(u.get(actor.id))))throw forbidden();
      if(!row.ended_at){
        const next=await q.one<Assignment>(`update platform_staff_cabinet_assignments set ended_at=clock_timestamp(),ended_by=$2 where id=$1 and ended_at is null returning ${columns}`,[id,actor.id]);
        if(!next)throw conflict('staff_assignment_changed');
        await audit(q,actor.id,'platform.staff_ended',next);
      }
      return {recipientId:actor.id===row.issuer_id?row.subject_id:row.issuer_id};
    });
  }
  private async requireReportAssignment(q:Queryable,actor:StaffSessionActor,id:string,role:PlatformStaffRole){
    const {row,u}=await this.locked(q,actor,id);
    if(row.subject_id!==actor.id||row.staff_role!==role||!row.accepted_at||row.ended_at||!employee(u.get(actor.id))||!owner(u.get(row.issuer_id)))throw forbidden();
  }
  async accountantLedger(actor:StaffSessionActor,id:string){
    return this.db.tx(async q=>{
      await this.requireReportAssignment(q,actor,id,'accountant');
      return readStaffLedger(q);
    });
  }
  async accountantLedgerDaily(actor:StaffSessionActor,id:string,window:StaffLedgerWindow){
    const w=parseStaffLedgerWindow(window);
    return this.db.tx(async q=>{
      await this.requireReportAssignment(q,actor,id,'accountant');
      return readStaffLedgerDaily(q,w);
    });
  }
  async report(actor:StaffSessionActor,id:string,role:PlatformStaffRole){
    if(!isStaffRole(role))throw bad('invalid_staff_role');
    return this.db.tx(async q=>{
      await this.requireReportAssignment(q,actor,id,role);
      // Fixed previous complete UTC calendar month; no arbitrary filters.
      const period=await q.one<{from:string;to:string}>(`select to_char(date_trunc('month',clock_timestamp() at time zone 'UTC')-interval '1 month','YYYY-MM-DD') as "from",to_char(date_trunc('month',clock_timestamp() at time zone 'UTC'),'YYYY-MM-DD') as "to"`);
      if(!period)throw Error('period unavailable');
      const p=[period.from+'T00:00:00Z',period.to+'T00:00:00Z'];
      if(role==='accountant'){
        // Same ledger as the platform; no new balance or inferred cash flow.
        const data=await q.one(`select count(*)::text as entries,
          coalesce(sum(amount) filter(where account='platform'),0)::text as "platformNet",
          coalesce(-sum(amount) filter(where account='client' and kind='payment'),0)::text as "clientPayments",
          coalesce(sum(amount) filter(where account='client' and kind='refund'),0)::text as refunds
          from ledger_entries where created_at >= $1::timestamptz and created_at < $2::timestamptz`,p);
        return {role,period,data};
      }
      if(role==='analyst'){
        // One fixed coarse metric, suppress small distinct-client samples.
        const data=await q.one(`select case when count(distinct client_id)>=10 then count(*)::text else null end as "orders"
          from orders where created_at >= $1::timestamptz and created_at < $2::timestamptz`,p);
        return {role,period,data};
      }
      // Commission promotions are NOT advertising attribution. Only show a
      // count of current enabled promotions; no rates or private notes.
      const data=await q.one(`select count(*)::text as "activePromotions" from commission_campaigns
        where enabled and starts_at<=clock_timestamp() and ends_at>clock_timestamp()`);
      return {role,period:null,data,attribution:'unavailable'};
    });
  }
}
