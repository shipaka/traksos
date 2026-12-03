import type {Queryable} from '../db/index.ts';
import {bad,conflict,forbidden} from '../http/router.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Context={orderId:string;costMinor:number;earningMinor:string;refundChargesMinor:string;payoutMinor:string;postingEntries:string;workPaymentLinkedEarningEntries:string};
type Evidence={category:string;amountMinor:number;spentOn:string;basis:'direct'|'allocated'|'unlinked';revision:number|null;
  estimatedReimbursementMinor:number|null;unavailableMinor:number;unlinkedMinor:number;contexts:Context[];partCount:number;validParts:boolean};

// Work payments are aggregate service payments, not expense-level receipts.
// Only the performer's existing ledger movements are visible. Never infer
// expense reimbursement or bank receipt from an earning or a captured payment.
export async function performerExpenseReimbursementEvidence(db:Queryable,actorId:string,expenseId:string){
  if(typeof expenseId!=='string'||!uuid.test(expenseId))throw bad('bad_expense','Некорректный расход');
  const row=await db.one<Evidence>(`with actor as (
    select id from users where id=$1 and status='active' and deleted_at is null
      and delete_requested_at is null and admin_preview_until is null
      and ('master'=any(roles) or 'tow'=any(roles))
  ), source as (
    select e.id,e.performer_id,e.category,e.amount_minor,e.spent_on,e.order_id
    from actor a join performer_expenses e on e.performer_id=a.id
    where e.id=$2 and e.voided_at is null
  ), latest as (
    select s.*,v.revision,v.action,v.source_amount_minor,v.source_spent_on,v.expected_reimbursement_minor,v.allocations
    from source s left join lateral (
      select * from performer_expense_allocation_versions v
      where v.performer_id=s.performer_id and v.expense_id=s.id order by v.revision desc limit 1
    ) v on s.order_id is null
  ), parts as (
    select s.order_id,s.amount_minor,1 weight from latest s where s.order_id is not null or s.action is distinct from 'save'
    union all
    select p."orderId",p."amountMinor",p.weight from latest s
    cross join lateral jsonb_to_recordset(case when s.action='save' then s.allocations else '[]'::jsonb end)
      p("orderId" uuid,"amountMinor" integer,weight integer)
  ), scoped as (
    select p.order_id,o.id visible_id,p.amount_minor,p.weight from parts p cross join actor a
    left join orders o on o.id=p.order_id and o.performer_id=a.id
  ), contexts as (
    select p.visible_id as "orderId",p.amount_minor as "costMinor",
      coalesce(sum(l.amount::numeric) filter(where l.kind='earning'),0)::text as "earningMinor",
      coalesce(sum(l.amount::numeric) filter(where l.kind='refund_charge'),0)::text as "refundChargesMinor",
      coalesce(sum(l.amount::numeric) filter(where l.kind='payout'),0)::text as "payoutMinor",
      count(l.id)::text as "postingEntries",
      count(l.id) filter(where l.kind='earning' and pay.kind='work')::text as "workPaymentLinkedEarningEntries"
    from scoped p cross join actor a left join ledger_entries l
      on l.order_id=p.visible_id and l.performer_id=a.id and l.account='performer'
    left join payments pay on pay.id=l.payment_id and pay.order_id=l.order_id
    where p.visible_id is not null group by p.visible_id,p.amount_minor
  ) select s.category,s.amount_minor as "amountMinor",s.spent_on::text as "spentOn",
    case when s.order_id is not null then 'direct' when s.action='save' then 'allocated' else 'unlinked' end basis,
    case when s.action='save' then s.revision else null end revision,
    case when s.action='save' then s.expected_reimbursement_minor else null end "estimatedReimbursementMinor",
    (select coalesce(sum(amount_minor) filter(where order_id is not null and visible_id is null),0)::int from scoped) "unavailableMinor",
    (select coalesce(sum(amount_minor) filter(where order_id is null),0)::int from scoped) "unlinkedMinor",
    coalesce((select jsonb_agg(to_jsonb(c) order by c."orderId") from contexts c),'[]'::jsonb) contexts,
    (select count(*)::int from parts) "partCount",
    (select coalesce(sum(amount_minor::numeric)=s.amount_minor::numeric,false)
      and count(*) filter(where amount_minor>=0 and weight between 1 and 10000)=count(*)
      and (s.action is distinct from 'save' or (count(*) between 2 and 20 and count(distinct order_id)=count(*)))
      from parts) and (s.action is distinct from 'save' or
        (s.source_amount_minor=s.amount_minor and s.source_spent_on=s.spent_on)) "validParts"
    from latest s`,[actorId,expenseId.toLowerCase()]);
  if(!row)throw forbidden('Расход недоступен');
  if(row.validParts!==true||row.contexts.length>20||
    row.contexts.reduce((n,c)=>n+c.costMinor,0)+row.unavailableMinor+row.unlinkedMinor!==row.amountMinor)
    throw conflict('expense_allocation_integrity','Распределение требует проверки');
  const {validParts:_,partCount:__,...visible}=row;
  return {version:1 as const,expenseId:expenseId.toLowerCase(),currency:'RUB' as const,...visible,
    contextBasis:'all_recorded_order_postings' as const,reimbursementStatus:'unknown' as const,
    confirmedReimbursementMinor:null,bankReceiptConfirmed:false as const,
    changesLedger:false as const,includeContextInExpenseTotals:false as const};
}
