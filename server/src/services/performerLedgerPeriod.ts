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
type PeriodRow = PerformerLedgerPeriod['movements'] & { slot: number };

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
    `select p.slot, ${movementAggregates}
       from users u
       cross join (values ${values}) as p(slot, from_date, until_date)
       left join ledger_entries l on l.performer_id=u.id and l.account='performer'
         and l.created_at >= (p.from_date::timestamp at time zone 'Europe/Moscow')
         and l.created_at < (p.until_date::timestamp at time zone 'Europe/Moscow')
      where u.id=$1::uuid and u.status='active' and u.deleted_at is null
        and ('master'=any(u.roles) or 'tow'=any(u.roles))
      group by u.id, p.slot order by p.slot`,
    [actorId, ...periods.flatMap(p=>[p.fromDate,p.untilDate])]);
  if (rows.length !== periods.length || rows.some((row, i)=>row.slot !== i))
    throw forbidden('Финансовая статистика доступна только действующему исполнителю');
  return rows.map(({slot, ...movements})=>({ ...periods[slot]!, timeZone:'Europe/Moscow', currency:'RUB',
    movements, bankReceiptConfirmed:false, expenseCoverage:'unknown' }));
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
