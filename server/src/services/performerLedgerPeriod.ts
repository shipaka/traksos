import type { Queryable } from '../db/index.ts';
import { bad, forbidden } from '../http/router.ts';

// #341: period movements, not the current outstanding balance or tax profit.
// The actor ID must come from the authenticated session, never a requested
// performer ID. There is no new ledger or bank confirmation in this service.
function civilDate(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return null;
  const ms = Date.parse(value + 'T00:00:00.000Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
}

export interface PerformerOrderActivity {
  completedOrders: string;
  completedCashOrders: string;
  recordedOnlineSettlements: string;
  recordedInvoiceSettlements: string;
  recordedSettledOrders: string;
  // Historic recorded settlements, not current unrefunded receipts.
  coverage: 'partial';
}

export interface PerformerClientActivity {
  distinctPayers: string;
  firstObservedPayers: string;
  returningPayers: string;
  multipleOrdersInPeriod: string;
  unclassifiedOrders: string;
  basis: 'observed_completed_orders';
  historyCoverage: 'unknown';
}

export interface PerformerLedgerPeriod {
  fromDate: string;
  untilDate: string;
  timeZone: 'Europe/Moscow';
  currency: 'RUB';
  // All fields are exact signed minor-unit strings, except counts.
  movements: {
    earnings: string;
    payouts: string;
    adjustments: string;
    refundCharges: string;
    points: string;
    legacyCashCommission: string;
    legacyCashCommissionPaid: string;
    other: string;
    net: string;
    entries: string;
    otherEntries: string;
  };
  orderActivity: PerformerOrderActivity;
  clientActivity: PerformerClientActivity;
  bankReceiptConfirmed: false;
  expenseCoverage: 'unknown';
}

const movementAggregates = `coalesce(sum(l.amount) filter (where l.kind='earning'),0)::text as earnings,
            coalesce(sum(l.amount) filter (where l.kind='payout'),0)::text as payouts,
            coalesce(sum(l.amount) filter (where l.kind='adjustment'),0)::text as adjustments,
            coalesce(sum(l.amount) filter (where l.kind='refund_charge'),0)::text as "refundCharges",
            coalesce(sum(l.amount) filter (where l.kind='points'),0)::text as points,
            coalesce(sum(l.amount) filter (where l.kind='cash_commission'),0)::text as "legacyCashCommission",
            coalesce(sum(l.amount) filter (where l.kind='cash_commission_paid'),0)::text as "legacyCashCommissionPaid",
            coalesce(sum(l.amount) filter (where l.kind is null or l.kind not in ('earning','payout','adjustment','refund_charge','points','cash_commission','cash_commission_paid')),0)::text as other,
            coalesce(sum(l.amount),0)::text as net,
            count(l.id)::text as entries,
            count(l.id) filter (where l.kind is null or l.kind not in ('earning','payout','adjustment','refund_charge','points','cash_commission','cash_commission_paid'))::text as "otherEntries"`;

type Period = { fromDate: string; untilDate: string };
type PeriodRow = PerformerLedgerPeriod['movements'] & { slot: number; orderActivity: PerformerOrderActivity; clientActivity: PerformerClientActivity };

function validatePeriod(period: Period) {
  const from = civilDate(period.fromDate), until = civilDate(period.untilDate);
  // Half-open range in Moscow civil dates. Cap each query range.
  if (from === null || until === null || until <= from || (until - from) / 86_400_000 > 366)
    throw bad('bad_finance_period', 'Укажите корректный период от 1 до 366 календарных дней');
}

async function readPeriods(db: Queryable, actorId: string, periods: [Period] | [Period, Period]): Promise<PerformerLedgerPeriod[]> {
  for (const period of periods) validatePeriod(period);
  // Fixed internal arity; all user values are bound parameters. One SQL
  // statement gives both periods and the live ACL the same MVCC snapshot.
  const values = periods.length === 1
    ? '(0,$2::date,$3::date)'
    : '(0,$2::date,$3::date),(1,$4::date,$5::date)';
  const rows = await db.query<PeriodRow>(
    `with actor as (
       select id from users where id=$1::uuid and status='active' and deleted_at is null
         and ('master'=any(roles) or 'tow'=any(roles))
     ), periods(slot,from_date,until_date) as (values ${values}),
     ranges as (
       select slot, from_date::timestamp at time zone 'Europe/Moscow' as start_at,
         until_date::timestamp at time zone 'Europe/Moscow' as end_at from periods
     ), movements as (
       select p.slot, ${movementAggregates}
         from actor u cross join ranges p
         left join ledger_entries l on l.performer_id=u.id and l.account='performer'
           and l.created_at >= p.start_at and l.created_at < p.end_at
        group by p.slot
     ), owned as (
       select o.id,o.performer_id,o.client_id,o.payment_method,o.completed_at
         from actor u join orders o on o.performer_id=u.id
        where o.status='completed'
     ), activity as (
       select o.*,
         case when o.payment_method='online' and exists (
           select 1 from ledger_entries l where l.order_id=o.id and l.performer_id=o.performer_id
             and l.account='performer' and l.kind='earning'
         ) then (select min(e.created_at) from order_events e
           where e.order_id=o.id and e.type='paid' and e.actor_id is null)
         when o.payment_method='invoice' then (
           select min(a.created_at) from payments pay join audit_log a
             on a.action='invoice.paid' and a.target=pay.id::text and a.actor_id is not null
            where pay.order_id=o.id and pay.method='invoice' and pay.kind='work'
              and pay.status in ('captured','partially_refunded','refunded')
              and (select count(*) from payments other where other.order_id=o.id)=1
              and exists (select 1 from ledger_entries l where l.order_id=o.id
                and l.payment_id=pay.id and l.performer_id=o.performer_id
                and l.account='performer' and l.kind='earning')
         ) end as settled_at
       from owned o
     ), counts as (
       select p.slot, jsonb_build_object(
         'completedOrders',count(o.id) filter (where o.completed_at>=p.start_at and o.completed_at<p.end_at)::text,
         'completedCashOrders',count(o.id) filter (where o.payment_method='cash' and o.completed_at>=p.start_at and o.completed_at<p.end_at)::text,
         'recordedOnlineSettlements',count(o.id) filter (where o.payment_method='online' and o.settled_at>=p.start_at and o.settled_at<p.end_at)::text,
         'recordedInvoiceSettlements',count(o.id) filter (where o.payment_method='invoice' and o.settled_at>=p.start_at and o.settled_at<p.end_at)::text,
         'recordedSettledOrders',count(o.id) filter (where o.settled_at>=p.start_at and o.settled_at<p.end_at)::text,
         'coverage','partial') as "orderActivity"
       from ranges p cross join actor u left join activity o on
         (o.completed_at>=p.start_at and o.completed_at<p.end_at)
         or (o.settled_at>=p.start_at and o.settled_at<p.end_at)
       group by p.slot
     ), payer_periods as (
       -- Group only payers with a completed order in the selected range.
       -- Historical identity is the original payer, not today's vehicle owner
       -- or the driver who created the order. No identity leaves this query.
       select p.slot,o.client_id,count(*)::bigint as orders_in_period,
         exists (select 1 from owned prior where prior.client_id=o.client_id
           and prior.completed_at<p.start_at) as seen_before
       from ranges p cross join actor u join owned o
         on o.completed_at>=p.start_at and o.completed_at<p.end_at
       where o.client_id is not null
       group by p.slot,p.start_at,o.client_id
     ), cohorts as (
       select p.slot,jsonb_build_object(
         'distinctPayers',count(c.client_id)::text,
         'firstObservedPayers',count(c.client_id) filter (where not c.seen_before)::text,
         'returningPayers',count(c.client_id) filter (where c.seen_before)::text,
         'multipleOrdersInPeriod',count(c.client_id) filter (where c.orders_in_period>1)::text,
         'unclassifiedOrders',(select count(*)::text from owned o where o.client_id is null
           and o.completed_at>=p.start_at and o.completed_at<p.end_at),
         'basis','observed_completed_orders','historyCoverage','unknown') as "clientActivity"
       from ranges p cross join actor u left join payer_periods c on c.slot=p.slot
       group by p.slot,p.start_at,p.end_at
     )
     select m.*,c."orderActivity",a."clientActivity" from movements m
       join counts c on c.slot=m.slot join cohorts a on a.slot=m.slot order by m.slot`,
    [actorId, ...periods.flatMap(p=>[p.fromDate,p.untilDate])]);
  if (rows.length !== periods.length || rows.some((row, i)=>row.slot !== i))
    throw forbidden('Финансовая статистика доступна только действующему исполнителю');
  return rows.map(({slot, orderActivity, clientActivity, ...movements})=>({ ...periods[slot]!, timeZone:'Europe/Moscow', currency:'RUB',
    movements, orderActivity, clientActivity, bankReceiptConfirmed:false, expenseCoverage:'unknown' }));
}

export async function performerLedgerPeriod(db: Queryable, actorId: string, fromDate: string, untilDate: string): Promise<PerformerLedgerPeriod> {
  return (await readPeriods(db,actorId,[{fromDate,untilDate}]))[0]!;
}

export interface PerformerLedgerComparison {
  current: PerformerLedgerPeriod;
  reference: PerformerLedgerPeriod;
  periodsOverlap: boolean;
}

// Do not turn ledger movements into profit, bank receipts or inferred
// percentage growth. Overlap is explicit; the two totals must not be added.
export async function performerLedgerComparison(db: Queryable, actorId: string, current: Period, reference: Period): Promise<PerformerLedgerComparison> {
  const [a,b] = await readPeriods(db,actorId,[current,reference]);
  return {current:a!, reference:b!, periodsOverlap: current.fromDate < reference.untilDate && reference.fromDate < current.untilDate};
}

type OrderMovementGroup = PerformerLedgerPeriod['movements'] & { orderId: string | null };
interface OrderDetailSnapshot {
  totalOrderGroups: string;
  unallocated: OrderMovementGroup | null;
  groups: OrderMovementGroup[];
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Group only this performer's recorded postings by their explicit order ID.
// No allocation of unlinked payouts, and no order/customer metadata exposure.
export async function performerLedgerOrderDetail(db: Queryable, actorId: string, period: Period,
  afterOrderId: string | null = null, limit = 50) {
  validatePeriod(period);
  if ((afterOrderId !== null && !uuid.test(afterOrderId)) || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw bad('bad_finance_period','Некорректная страница финансовых операций');
  const row = await db.one<OrderDetailSnapshot>(
    `with actor as (
       select id from users where id=$1::uuid and status='active' and deleted_at is null
         and ('master'=any(roles) or 'tow'=any(roles))
     ), grouped as (
       select l.order_id as "orderId", ${movementAggregates}
         from actor a join ledger_entries l on l.performer_id=a.id and l.account='performer'
        where l.created_at >= ($2::date::timestamp at time zone 'Europe/Moscow')
          and l.created_at < ($3::date::timestamp at time zone 'Europe/Moscow')
        group by l.order_id
     ), page as (
       select * from grouped where "orderId" is not null
         and ($4::uuid is null or "orderId" > $4::uuid)
       order by "orderId" limit $5
     )
     select (select count(*)::text from grouped where "orderId" is not null) as "totalOrderGroups",
       (select to_jsonb(g) from grouped g where "orderId" is null) as unallocated,
       coalesce((select jsonb_agg(to_jsonb(p) order by p."orderId") from page p),'[]'::jsonb) as groups
     from actor`,
    [actorId,period.fromDate,period.untilDate,afterOrderId,limit+1]);
  if (!row) throw forbidden('Финансовая статистика доступна только действующему исполнителю');
  const groups=row.groups.slice(0,limit);
  return { ...period, timeZone:'Europe/Moscow' as const, currency:'RUB' as const,
    totalOrderGroups:row.totalOrderGroups, unallocated:row.unallocated, groups,
    nextAfterOrderId:row.groups.length>limit ? groups[groups.length-1]!.orderId : null,
    // Pages are current reads, not a frozen export across requests.
    bankReceiptConfirmed:false as const, expenseCoverage:'unknown' as const };
}
