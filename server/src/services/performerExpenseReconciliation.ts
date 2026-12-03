import type {Queryable} from '../db/index.ts';
import {bad,forbidden} from '../http/router.ts';

type Period={fromDate:string;untilDate:string};
type Bucket='order'|'unavailable'|'unlinked';
type Amounts={earningsMinor:string;earningEntries:string;refundChargesMinor:string;
  adjustmentsMinor:string;payoutsMinor:string;ledgerEntries:string;expenseMinor:string|null;expenseEntries:string};
type Group=Amounts&{bucket:Bucket;orderId:string|null};
type Snapshot={groups:Group[];unlinked:Group|null;unavailable:Group|null;totals:Amounts;totalOrders:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function civilDate(value:string){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-'))return null;
  const ms=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:null;
}
function withDifference<T extends Amounts>(row:T){
  // This is an explicitly partial comparison, not profit or available balance.
  // Never substitute zero for missing expense or earning evidence.
  return {...row,earningsLessKnownExpensesMinor:row.expenseMinor!==null&&row.earningEntries!=='0'
    ?(BigInt(row.earningsMinor)-BigInt(row.expenseMinor)).toString():null};
}
const aggregates=`coalesce(sum(earnings),0)::text as "earningsMinor",
  coalesce(sum(earning_count),0)::text as "earningEntries",
  coalesce(sum(refunds),0)::text as "refundChargesMinor",
  coalesce(sum(adjustments),0)::text as "adjustmentsMinor",
  coalesce(sum(payouts),0)::text as "payoutsMinor",
  coalesce(sum(ledger_count),0)::text as "ledgerEntries",
  sum(expenses)::text as "expenseMinor",
  coalesce(sum(expense_count),0)::text as "expenseEntries"`;

// Same statement for both sources, no cross-product of expense and posting rows.
// Ledger posting date and expense civil date are distinct attribution bases.
// A currently unavailable order is never exposed by its identifier.
export async function performerExpenseReconciliation(db:Queryable,actorId:string,period:Period,
  afterOrderId:string|null=null,limit=30){
  const from=civilDate(period.fromDate),until=civilDate(period.untilDate);
  if(from===null||until===null||until<=from||until-from>366*86400000||
    (afterOrderId!==null&&!uuid.test(afterOrderId))||!Number.isInteger(limit)||limit<1||limit>50)
    throw bad('bad_finance_period','Некорректный период или страница сопоставления');
  const row=await db.one<Snapshot>(`with actor as (
    select id from users where id=$1 and status='active' and deleted_at is null
      and delete_requested_at is null and admin_preview_until is null
      and ('master'=any(roles) or 'tow'=any(roles))
  ), ledger as (
    select l.order_id,
      coalesce(sum(l.amount::numeric) filter(where l.kind='earning'),0) earnings,
      count(*) filter(where l.kind='earning') earning_count,
      coalesce(sum(l.amount::numeric) filter(where l.kind='refund_charge'),0) refunds,
      coalesce(sum(l.amount::numeric) filter(where l.kind='adjustment'),0) adjustments,
      coalesce(sum(l.amount::numeric) filter(where l.kind='payout'),0) payouts,
      count(*) ledger_count,null::numeric expenses,0::bigint expense_count
    from actor a join ledger_entries l on l.performer_id=a.id and l.account='performer'
    where l.created_at >= ($2::date::timestamp at time zone 'Europe/Moscow')
      and l.created_at < ($3::date::timestamp at time zone 'Europe/Moscow')
    group by l.order_id
  ), costs as (
    select e.order_id,0::numeric earnings,0::bigint earning_count,0::numeric refunds,
      0::numeric adjustments,0::numeric payouts,0::bigint ledger_count,
      sum(e.amount_minor::numeric) expenses,count(*) expense_count
    from actor a join performer_expenses e on e.performer_id=a.id
    where e.voided_at is null and e.spent_on >= $2::date and e.spent_on < $3::date
    group by e.order_id
  ), sources as (
    select * from ledger union all select * from costs
  ), scoped as (
    select case when s.order_id is null then 'unlinked'
      when o.id is null then 'unavailable' else 'order' end bucket,
      o.id as "orderId",s.earnings,s.earning_count,s.refunds,s.adjustments,s.payouts,
      s.ledger_count,s.expenses,s.expense_count
    from sources s cross join actor a left join orders o on o.id=s.order_id and o.performer_id=a.id
  ), grouped as (
    select bucket,"orderId",${aggregates} from scoped group by bucket,"orderId"
  ), page as (
    select * from grouped where bucket='order' and ($4::uuid is null or "orderId">$4::uuid)
    order by "orderId" limit $5
  ), totals as (select ${aggregates} from scoped)
  select coalesce((select jsonb_agg(to_jsonb(p) order by p."orderId") from page p),'[]'::jsonb) groups,
    (select to_jsonb(g) from grouped g where bucket='unlinked') unlinked,
    (select to_jsonb(g) from grouped g where bucket='unavailable') unavailable,
    (select to_jsonb(t) from totals t) totals,
    (select count(*)::text from grouped where bucket='order') as "totalOrders"
  from actor`,[actorId,period.fromDate,period.untilDate,afterOrderId,limit+1]);
  if(!row)throw forbidden('Сопоставление доступно только действующему исполнителю');
  const groups=row.groups.slice(0,limit).map(withDifference);
  return {version:1 as const,...period,timeZone:'Europe/Moscow' as const,currency:'RUB' as const,
    basis:'posting_date_and_expense_date' as const,expenseCoverage:'self_reported_partial' as const,
    bankReceiptConfirmed:false as const,profitConfirmed:false as const,
    groups,totals:withDifference(row.totals),totalOrders:row.totalOrders,
    unlinked:row.unlinked?withDifference(row.unlinked):null,
    unavailable:row.unavailable?withDifference(row.unavailable):null,
    nextAfterOrderId:row.groups.length>limit?groups[groups.length-1]!.orderId:null};
}
