import type {Queryable} from '../db/index.ts';
import {bad,forbidden} from '../http/router.ts';
import {ids} from './fleetOrganizationInvitations.ts';

type Invoice={id:string;invoiceNumber:string;amountKopecks:string;documentStatus:string;bankStatus:string|null;issuedAt:string};
type Page={authorized:boolean;invoices:Invoice[]};

// Only isolated pilot data. A prebound scope is necessary, never infer company
// ownership from the current user's INN, employer, payer or current vehicle.
// All checks and disclosure occur in the same PostgreSQL statement.
export async function readFleetAccountantCabinet(q:Queryable,actor:string,org:string,limit:number,after:string|null=null,filters:{number?:string;document?:string;bank?:string}={}){
  ids(actor,org);
  if(after!==null)ids(after);
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw bad('invalid_limit');
  const number=filters.number?.trim()??'';
  const document=filters.document??'',bank=filters.bank??'';
  if(number.length>100||!['','issued','sending','needs_review'].includes(document)||!['','payment_waiting','payment_paid','payment_expired','unknown'].includes(bank))throw bad('invalid_invoice_filter');
  const result=await q.one<Page>(`
    with access as (
      select o.id as organization_id,o.created_by as owner_id
      from fleet_organizations o
      join fleet_organization_memberships m on m.organization_id=o.id
        and m.user_id=$1 and m.member_role='accountant' and m.ended_at is null
      join users a on a.id=m.user_id
      join users u on u.id=o.created_by
      join fleet_organization_memberships own on own.organization_id=o.id
        and own.user_id=u.id and own.member_role='owner' and own.ended_at is null
      where o.id=$2
        and a.status='active' and a.deleted_at is null and a.delete_requested_at is null
        and a.admin_preview_until is null and a.owner_id is null
        and a.roles in (array['client']::text[],array['driver']::text[])
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.owner_id is null and u.roles=array['client']::text[]
        and (select count(*) from fleet_organizations sibling
          join fleet_organization_memberships sm on sm.organization_id=sibling.id
            and sm.user_id=u.id and sm.member_role='owner' and sm.ended_at is null
          where sibling.created_by=u.id)=1
    ), page as (
      select d.payment_id::text as id,d.invoice_number as "invoiceNumber",
        d.total_kopecks::text as "amountKopecks",d.status as "documentStatus",
        d.bank_payment_status as "bankStatus",d.created_at as "issuedAt"
      from access a
      join fleet_organization_invoice_scopes s on s.organization_id=a.organization_id and s.revoked_at is null
      join fleet_organization_legal_profiles l on l.organization_id=s.organization_id and l.revision=s.legal_revision
      join tochka_invoice_documents d on d.payment_id=s.payment_id
        and d.snapshot_payer_id=a.owner_id and d.buyer_snapshot is not null
        and d.buyer_inn=l.inn and d.buyer_snapshot->'buyer'->>'taxCode'=l.inn
      join payments p on p.id=d.payment_id and p.order_id=d.order_id and p.method='invoice'
      where ($3::uuid is null or d.payment_id>$3::uuid)
        and ($5::text='' or lower(d.invoice_number)=lower($5::text))
        and ($6::text='' or d.status=$6::text)
        and ($7::text='' or ($7::text='unknown' and d.bank_payment_status is null) or d.bank_payment_status=$7::text)
        and d.total_kopecks=p.total
        and not exists(select 1 from fleet_organization_legal_profiles other
          where other.organization_id=l.organization_id and other.inn<>l.inn)
      order by d.payment_id limit $4
    )
    select exists(select 1 from access) as authorized,
      coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from page p),'[]'::jsonb) as invoices
  `,[actor,org,after,limit+1,number,document,bank]);
  if(!result?.authorized)throw forbidden();
  const invoices=result.invoices.slice(0,limit);
  return {invoices,nextCursor:result.invoices.length>limit?invoices[invoices.length-1].id:null};
}
