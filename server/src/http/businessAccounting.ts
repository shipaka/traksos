import {z} from 'zod';
import {bad,conflict,forbidden,parse,Raw,type AuthedCtx,type Router} from './router.ts';
import type {Db,Queryable} from '../db/index.ts';
import {normalizePhone} from '../util.ts';
import {bankEntry,net,reportCsv,type AccountingRow} from '../domain/accountingReport.ts';
import {fleetAccountantAccess,fleetInvoiceChecks,fleetInvoiceSources} from '../services/fleetAccountantCabinet.ts';

const root='/api/accounting';
const uuid=z.string().uuid();
const active=(u:string)=>`${u}.status='active' and ${u}.deleted_at is null and ${u}.delete_requested_at is null and ${u}.admin_preview_until is null`;
const validCenter=`s.verification='approved' and 'service'=any(o.roles) and ${active('o')}`;
const available=`g.ended_at is null and (g.accepted_at is not null or g.expires_at>clock_timestamp())`;
const staffJoin=`from station_accountant_access g join service_centers s on s.id=g.center_id and s.owner_id=g.granted_by
 join users o on o.id=s.owner_id join users e on e.id=g.employee`;
const ownerJoin='from service_centers s join users o on o.id=s.owner_id';
const canStart=`u.roles=array['client']::text[] and u.owner_id is null and nullif(trim(u.company_name),'') is not null
 and ${active('u')} and not exists(select 1 from fleet_organizations where created_by=u.id)
 and not exists(select 1 from fleet_organization_memberships where user_id=u.id and ended_at is null)`;
const access=`with access as (
 select s.id ${ownerJoin} where s.owner_id=$1 and s.id=$2 and ${validCenter}
 union select s.id ${staffJoin} where g.employee=$1 and s.id=$2 and ${validCenter}
 and ${active('e')} and g.accepted_at is not null and g.ended_at is null
)`;
const stationRows=`select b.id::text as source,b.number::text as number,b.invoiced_at as date,
 'invoice' as kind,'unknown' as method,greatest(0,b.amount+coalesce(b.client_fee,0)-coalesce(b.discount,0))::text as amount,null::timestamptz as settled,null::uuid as document
 from access a join service_bookings b on b.center_id=a.id
 where b.amount is not null and b.invoiced_at is not null and b.status in ('invoiced','closed','disputed')
 union all
 select e.id::text,b.number::text,e.created_at,e.kind::text,e.method::text,e.amount::text,m.settled_at,null::uuid
 from access a join service_bookings b on b.center_id=a.id join service_payment_events e on e.booking_id=b.id
 left join accounting_statement_matches m on m.station_event_id=e.id and m.reversed_at is null
 and e.method='invoice' and m.amount_kopecks=e.amount and m.direction=e.kind::text`;
const fleetRows=`select d.payment_id::text as source,d.invoice_number as number,d.created_at as date,
 case when m.payment_id is null then 'invoice' else 'receipt' end as kind,'invoice' as method,
 d.total_kopecks::text as amount,m.settled_at as settled,d.payment_id as document
 ${fleetInvoiceSources}
 left join accounting_statement_matches m on m.payment_id=p.id and m.reversed_at is null
 and m.amount_kopecks=d.total_kopecks and m.direction='receipt' and p.status='captured'
 where d.status='issued' ${fleetInvoiceChecks}`;

async function audit(q:Queryable,actor:string,action:string,target:string){
  await q.query('insert into audit_log(actor_id,action,target) values ($1,$2,$3)',[actor,'accounting.'+action,target]);
}

export function registerBusinessAccounting(r:Router,db:Db,fleet:boolean,
  bank:{pdf(id:string):Promise<Buffer>}|null,notifier:{live(ids:string[],event:Record<string,unknown>):void}){
  if(db.driver!=='pg')return;
  const signal=(...ids:string[])=>notifier.live(ids,{type:'accounting_access'});
  r.get(root,true,async(c:AuthedCtx)=>{
    const actor=c.user.id;
    const centers=await db.query(`select s.id,s.name ${ownerJoin} where s.owner_id=$1 and ${validCenter}`,[actor]);
    const grants=await db.query(`select g.id,s.id as center,s.name,g.accepted_at is not null as accepted,
      g.employee=$1 as mine,case when g.granted_by=$1 then coalesce(e.name,'Сотрудник') end as employee,
      case when g.granted_by=$1 then right(e.phone,4) end as suffix
      ${staffJoin} where ${available} and (g.granted_by=$1 or (g.employee=$1 and ${active('e')}))
      and ${validCenter} order by g.invited_at desc`,[actor]);
    const setup=fleet&&!!await db.one(`select id from users u where u.id=$1 and ${canStart}`,[actor]);
    return {centers,grants,setup,fleet,bank:!!bank};
  });
  if(fleet)r.post(root+'/fleet/start',true,async(c:AuthedCtx)=>{
    const actor=c.user.id;
    await db.tx(async q=>{
      await q.query('select id from users where id=$1 for update',[actor]);
      if(!await q.one(`select id from users u where u.id=$1 and ${canStart}`,[actor]))throw forbidden();
      const org=await q.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[actor]);
      await q.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org!.id,actor]);
      await audit(q,actor,'organization',org!.id);
    });
    notifier.live([actor],{type:'fleet_staff'});
    return {ok:true};
  });
  r.post(root+'/station/:center/invite',true,async(c:AuthedCtx)=>{
    const center=parse(uuid,c.params.center),actor=c.user.id;
    const phone=normalizePhone(parse(z.object({phone:z.string().max(30)}).strict(),c.body).phone);
    if(!phone)throw bad('phone','Проверьте номер');
    const target=await db.tx(async q=>{
      if(!await q.one(`select s.id ${ownerJoin} where s.id=$1 and s.owner_id=$2 and ${validCenter} for update of s`,[center,actor]))throw forbidden();
      const person=await q.one<{id:string}>(`select id from users e where phone=$1 and id<>$2 and ${active('e')} for share`,[phone,actor]);
      if(!person)throw bad('unavailable','Приглашение недоступно для этого номера');
      const args=[center,actor,person.id];
      await q.query(`update station_accountant_access set ended_at=now(),ended_by=$2
        where center_id=$1 and granted_by=$2 and employee=$3 and ended_at is null and accepted_at is null and expires_at<=clock_timestamp()`,args);
      const invite=await q.one<{id:string}>(`insert into station_accountant_access(center_id,granted_by,employee)
        values ($1,$2,$3) on conflict do nothing returning id`,args);
      if(!invite)throw conflict('exists','Приглашение или назначение уже есть');
      await audit(q,actor,'invite',invite.id);
      return person.id;
    });
    signal(actor,target);return {ok:true};
  });
  r.post(root+'/grants/:id/:action',true,async(c:AuthedCtx)=>{
    const actor=c.user.id,id=parse(uuid,c.params.id),action=parse(z.enum(['accept','end']),c.params.action);
    const grant=await db.tx(async q=>{
      const row=await q.one<{employee:string;granted_by:string}>(`select g.employee,g.granted_by ${staffJoin}
        where g.id=$1 and ${available} and ${validCenter} and
        ${action==='accept'?`g.employee=$2 and g.accepted_at is null and ${active('e')}`:
          '(g.granted_by=$2 or g.employee=$2)'} for update of g`,[id,actor]);
      if(!row)throw forbidden();
      if(action==='accept')await q.query('update station_accountant_access set accepted_at=now() where id=$1',[id]);
      else await q.query('update station_accountant_access set ended_at=now(),ended_by=$2 where id=$1',[id,actor]);
      await audit(q,actor,action,id);return row;
    });
    signal(grant.employee,grant.granted_by);return {ok:true};
  });
  r.get(root+'/:kind/:id/report',true,async(c:AuthedCtx)=>{
    const actor=c.user.id,id=parse(uuid,c.params.id),isFleet=parse(z.enum(['fleet','station']),c.params.kind)==='fleet';
    if(isFleet&&!fleet)throw forbidden();
    const mode=parse(z.enum(['all','bank']),c.query.get('mode'));
    const month=parse(z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),c.query.get('month'));
    const output=parse(z.enum(['view','csv']),c.query.get('output')??'view');
    const page=await db.one<{allowed:boolean;rows:AccountingRow[]}>(`
      ${isFleet?fleetAccountantAccess:access}, entries as (${isFleet?fleetRows:stationRows}),
      filtered as (select * from entries where
        to_char((case when $3='bank' then settled else date end) at time zone 'Europe/Moscow','YYYY-MM')=$4
        and ($3='all' or (method='invoice' and kind<>'invoice' and settled is not null))
        order by date desc,source limit 5001)
      select exists(select 1 from access) as allowed,
        coalesce((select jsonb_agg(to_jsonb(f) order by f.date desc,f.source) from filtered f),'[]'::jsonb) as rows`,
      [actor,id,mode,month]);
    if(!page?.allowed)throw forbidden();
    const rows=page.rows;
    if(rows.length>5000)throw conflict('volume','За месяц более 5000 строк. Неполная выгрузка запрещена.');
    if(output==='csv'){
      await audit(db,actor,'export.'+mode+'.'+month,id);
      return new Raw('text/csv; charset=utf-8',Buffer.from(reportCsv(rows,mode==='bank')),
        {'content-disposition':'attachment; filename="registry-'+mode+'-'+month+'.csv"','cache-control':'no-store'});
    }
    return {rows,net:net(rows),bankNet:net(rows.filter(bankEntry))};
  });
  if(fleet&&bank)r.get(root+'/fleet/:id/pdf/:payment',true,async(c:AuthedCtx)=>{
    const actor=c.user.id,id=parse(uuid,c.params.id),payment=parse(uuid,c.params.payment);
    const verify=async()=>{
      if(!await db.one(`${fleetAccountantAccess} select d.payment_id ${fleetInvoiceSources}
        where d.payment_id=$3 and d.status='issued' and d.bank_document_id is not null ${fleetInvoiceChecks}`,[actor,id,payment]))throw forbidden();
    };
    await verify();
    const pdf=await bank.pdf(payment);
    await verify();
    await audit(db,actor,'invoice.pdf',payment);
    return new Raw('application/pdf',pdf,{'content-disposition':'attachment; filename="invoice-'+payment+'.pdf"','cache-control':'no-store'});
  });
}

export async function accountingVisible(db:Db,actor:string,fleet:boolean){
  if(db.driver!=='pg')return false;
  return !!await db.one(`select 1 where
    exists(select 1 ${ownerJoin} where s.owner_id=$1 and ${validCenter})
    or exists(select 1 ${staffJoin} where g.employee=$1 and ${available} and ${active('e')} and ${validCenter})
    or ($2::boolean and (exists(select 1 from users u where u.id=$1 and ${canStart})
      or exists(select 1 from fleet_organization_memberships where user_id=$1 and ended_at is null and member_role in ('accountant','owner'))))`,
    [actor,fleet]);
}
