import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {normalizePhone} from '../util.ts';

export type PlatformStaffRole='accountant'|'analyst'|'advertiser';
type Account={id:string;phone:string;name:string|null;roles:string[];status:string;owner_id:string|null;deleted_at:Date|null;delete_requested_at:Date|null;admin_preview_until:Date|null};
type Assignment={id:string;subject_id:string;issuer_id:string;staff_role:PlatformStaffRole;accepted_at:Date|null;ended_at:Date|null;expires_at:Date;expired:boolean};
const roles=['accountant','analyst','advertiser'];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const valid=(...ids:string[])=>{if(!ids.every(x=>typeof x==='string'&&uuid.test(x)))throw bad('invalid_id');};
const active=(a:Account|undefined):a is Account=>!!a&&a.status==='active'&&!a.owner_id&&!a.deleted_at&&!a.delete_requested_at&&!a.admin_preview_until;
const owner=(a:Account|undefined)=>active(a)&&a.roles.includes('admin')&&!a.roles.includes('moderator')&&config.adminPhones.length===1&&config.adminPhones[0]===a.phone&&a.phone!==config.insurerPrimaryPhone;
const employee=(a:Account|undefined)=>active(a)&&a.roles.length===1&&['client','driver'].includes(a.roles[0])&&!config.adminPhones.includes(a.phone)&&!config.moderatorPhones.includes(a.phone)&&a.phone!==config.insurerPrimaryPhone&&a.phone!==config.recoveryContactPhone;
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
  async discover(actor:AuthUser){
    return this.db.tx(async q=>{
      const a=(await accounts(q,actor.id)).get(actor.id);
      if(owner(a))return {enabled:true,canManage:true,assignments:[]};
      if(!employee(a))return {enabled:true,canManage:false,assignments:[]};
      const items=await q.query<Assignment>(`select s.id,s.subject_id,s.issuer_id,s.staff_role,s.accepted_at,s.ended_at,s.expires_at,s.expires_at<=clock_timestamp() as expired
        from platform_staff_cabinet_assignments s join users u on u.id=s.issuer_id
        where s.subject_id=$1 and s.ended_at is null and (s.accepted_at is not null or s.expires_at>clock_timestamp())
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null and u.owner_id is null
        and 'admin'=any(u.roles) and not ('moderator'=any(u.roles)) and u.phone=$2`,[actor.id,config.adminPhones.length===1?config.adminPhones[0]:null]);
      return {enabled:true,canManage:false,assignments:items.map(view)};
    });
  }
  async list(actor:AuthUser){
    return this.db.tx(async q=>{
      if(!owner((await accounts(q,actor.id)).get(actor.id)))throw forbidden();
      const items=await q.query<Assignment&{name:string|null}>(`select s.id,s.subject_id,s.issuer_id,s.staff_role,s.accepted_at,s.ended_at,s.expires_at,s.expires_at<=clock_timestamp() as expired,u.name
        from platform_staff_cabinet_assignments s join users u on u.id=s.subject_id where s.issuer_id=$1 and s.ended_at is null
        order by s.invited_at desc limit 101`,[actor.id]);
      if(items.length>100)throw conflict('staff_list_limit');
      return {items:items.map(a=>({...view(a),name:a.name??'Сотрудник'}))};
    });
  }
  async listPage(actor:AuthUser,page:number){
    const pageSize=30;
    if(!Number.isSafeInteger(page)||page<1||page>1000)throw bad('invalid_staff_page');
    return this.db.tx(async q=>{
      if(!owner((await accounts(q,actor.id)).get(actor.id)))throw forbidden();
      // Same manager scope as the legacy list. A single statement computes
      // the count and page from the same snapshot, with a stable tie-break.
      const rows=await q.query<{total:string;item:(Assignment&{name:string|null})|null}>(`with scoped as (
        select s.id,s.subject_id,s.issuer_id,s.staff_role,s.accepted_at,s.ended_at,s.expires_at,
          s.expires_at<=statement_timestamp() as expired,u.name,s.invited_at
        from platform_staff_cabinet_assignments s join users u on u.id=s.subject_id
        where s.issuer_id=$1 and s.ended_at is null
      ), numbered as (
        select row_number() over(order by case when accepted_at is not null then 0 when not expired then 1 else 2 end, invited_at desc,id asc) as pos,
          id,subject_id,issuer_id,staff_role,accepted_at,ended_at,expires_at,expired,name
        from scoped
      ) select (select count(*)::text from scoped) as total,
          case when n.id is not null then row_to_json(n) else null end as item
        from (select 1) seed left join numbered n on n.pos>$2 and n.pos<=$2+$3
        order by n.pos`,[actor.id,(page-1)*pageSize,pageSize]);
      return {page,pageSize,total:Number(rows[0]?.total??0),
        items:rows.flatMap(({item})=>item?[{...view(item),name:item.name??'Сотрудник'}]:[])};
    });
  }
  async invite(actor:AuthUser,phoneInput:string,role:PlatformStaffRole){
    const phone=normalizePhone(phoneInput);
    if(!phone||!roles.includes(role))throw bad('invalid_staff_invitation');
    return this.db.tx(async q=>{
      // Check owner before searching a personal account.
      const ownerHint=await q.one<Account>('select id,phone,name,roles,status,owner_id,deleted_at,delete_requested_at,admin_preview_until from users where id=$1',[actor.id]);
      if(!owner(ownerHint??undefined))throw forbidden();
      const target=await q.one<{id:string}>('select id from users where phone=$1',[phone]);
      if(!target||target.id===actor.id)throw bad('invitation_unavailable','Приглашение недоступно');
      const u=await accounts(q,actor.id,target.id);
      if(!owner(u.get(actor.id)))throw forbidden();
      if(!employee(u.get(target.id)))throw bad('invitation_unavailable','Приглашение недоступно');
      // Close an expired pending invitation, never revoke accepted employment.
      await q.query(`update platform_staff_cabinet_assignments set ended_at=clock_timestamp(),ended_by=$2
        where subject_id=$1 and issuer_id=$2 and ended_at is null and accepted_at is null and expires_at<=clock_timestamp()`,[target.id,actor.id]);
      if(await q.one('select id from platform_staff_cabinet_assignments where subject_id=$1 and ended_at is null',[target.id]))throw conflict('staff_assignment_exists');
      const row=await q.one<Assignment>(`with stamp as (select clock_timestamp() as t)
        insert into platform_staff_cabinet_assignments(subject_id,issuer_id,staff_role,invited_at,expires_at)
        select $1,$2,$3,t,t+interval '1 hour' from stamp returning ${columns}`,[target.id,actor.id,role]);
      if(!row)throw Error('staff assignment missing');
      await audit(q,actor.id,'platform.staff_invited',row);
      return {assignment:view(row),recipientId:target.id};
    });
  }
  private async locked(q:Queryable,actor:AuthUser,id:string){
    valid(id,actor.id);
    const hint=await q.one<Assignment>(`select ${columns} from platform_staff_cabinet_assignments where id=$1 and (subject_id=$2 or issuer_id=$2)`,[id,actor.id]);
    if(!hint)throw notFound();
    const u=await accounts(q,hint.subject_id,hint.issuer_id);
    const row=await q.one<Assignment>(`select ${columns} from platform_staff_cabinet_assignments where id=$1 for update`,[id]);
    if(!row||row.subject_id!==hint.subject_id||row.issuer_id!==hint.issuer_id)throw notFound();
    return {row,u};
  }
  async accept(actor:AuthUser,id:string){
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
  async end(actor:AuthUser,id:string){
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
  async report(actor:AuthUser,id:string,role:PlatformStaffRole){
    if(!roles.includes(role))throw bad('invalid_staff_role');
    return this.db.tx(async q=>{
      const {row,u}=await this.locked(q,actor,id);
      if(row.subject_id!==actor.id||row.staff_role!==role||!row.accepted_at||row.ended_at||!employee(u.get(actor.id))||!owner(u.get(row.issuer_id)))throw forbidden();
      // Fixed previous complete UTC calendar month; no arbitrary filters.
      const period=await q.one<{from:string;to:string}>(`select to_char(date_trunc('month',clock_timestamp() at time zone 'UTC')-interval '1 month','YYYY-MM-DD') as "from",to_char(date_trunc('month',clock_timestamp() at time zone 'UTC'),'YYYY-MM-DD') as "to"`);
      if(!period)throw Error('period unavailable');
      const p=[period.from+'T00:00:00Z',period.to+'T00:00:00Z'];
      if(role==='accountant'){
        // Same ledger as the platform; no new balance or inferred cash flow.
        const data=await q.one(`select count(*)::text as entries,
          coalesce(sum(amount) filter(where account='platform'),0)::text as "platformNet",
          coalesce(-sum(amount) filter(where account='client' and kind='payment'),0)::text as "clientPayments",
          coalesce(sum(amount) filter(where account='client' and kind='refund'),0)::text as refunds,
          count(*) filter(where account='platform')::text as "platformEntries",
          coalesce(sum(amount) filter(where account='platform' and amount>0),0)::text as "platformCredits",
          coalesce(-sum(amount) filter(where account='platform' and amount<0),0)::text as "platformDebits",
          count(*) filter(where account='client' and kind='payment')::text as "clientPaymentEntries",
          count(*) filter(where account='client' and kind='refund')::text as "clientRefundEntries"
          from ledger_entries where created_at >= $1::timestamptz and created_at < $2::timestamptz`,p);
        return {role,period,data,calculatedAt:new Date().toISOString()};
      }
      if(role==='analyst'){
        // Fixed cohort of orders created in the previous closed UTC month.
        // Statuses are current, not a reconstruction of end-of-month status.
        // All three outcome buckets are withheld together when ANY nonempty
        // bucket has <10 distinct customers, preventing subtraction from total.
        const data=await q.one(`with cohort as (
          select client_id,case when status='completed' then 'completed'
            when status in ('cancelled','no_performer') then 'unfulfilled'
            else 'other' end as bucket
          from orders where created_at >= $1::timestamptz and created_at < $2::timestamptz
        ), grouped as (
          select bucket,count(*) as n,count(distinct client_id) as clients from cohort group by bucket
        ), privacy as (
          select count(distinct client_id)>=10 as total_ok from cohort
        ), allowed as (
          select total_ok,total_ok and not exists(select 1 from grouped where clients<10) as buckets_ok from privacy
        )
        select case when total_ok then (select count(*)::text from cohort) end as orders,
          case when buckets_ok then coalesce((select n from grouped where bucket='completed'),0)::text end as "completedOrders",
          case when buckets_ok then coalesce((select n from grouped where bucket='unfulfilled'),0)::text end as "unfulfilledOrders",
          case when buckets_ok then coalesce((select n from grouped where bucket='other'),0)::text end as "otherOrders"
        from allowed`,p);
        return {role,period,data,calculatedAt:new Date().toISOString()};
      }
      // Commission promotions are NOT advertising attribution. Only show a
      // count of current enabled promotions; no rates or private notes.
      const data=await q.one(`with stamp as (select clock_timestamp() as t)
        select count(*) filter(where enabled and starts_at<=t and ends_at>t)::text as "activePromotions",
          count(*) filter(where enabled and starts_at>t)::text as "scheduledPromotions",
          count(*) filter(where enabled and ends_at<=t)::text as "endedPromotions",
          count(*) filter(where not enabled)::text as "disabledPromotions"
        from commission_campaigns cross join stamp`);
      return {role,period:null,data,attribution:'unavailable',calculatedAt:new Date().toISOString()};
    });
  }
}
