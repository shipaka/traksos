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

export async function performerLedgerPeriod(db: Queryable, actorId: string, fromDate: string, untilDate: string): Promise<PerformerLedgerPeriod> {
  const from = civilDate(fromDate), until = civilDate(untilDate);
  // Half-open range in Moscow civil dates. Cap query size; no implicit today.
  if (from === null || until === null || until <= from || (until - from) / 86_400_000 > 366)
    throw bad('bad_finance_period', 'Укажите корректный период от 1 до 366 календарных дней');
  const result = await db.one<PerformerLedgerPeriod['movements']>(
    `select coalesce(sum(l.amount) filter (where l.kind='earning'),0)::text as earnings,
            coalesce(sum(l.amount) filter (where l.kind='payout'),0)::text as payouts,
            coalesce(sum(l.amount) filter (where l.kind='adjustment'),0)::text as adjustments,
            coalesce(sum(l.amount) filter (where l.kind='refund_charge'),0)::text as "refundCharges",
            coalesce(sum(l.amount) filter (where l.kind='points'),0)::text as points,
            coalesce(sum(l.amount) filter (where l.kind='cash_commission'),0)::text as "legacyCashCommission",
            coalesce(sum(l.amount) filter (where l.kind='cash_commission_paid'),0)::text as "legacyCashCommissionPaid",
            coalesce(sum(l.amount) filter (where l.kind is null or l.kind not in ('earning','payout','adjustment','refund_charge','points','cash_commission','cash_commission_paid')),0)::text as other,
            coalesce(sum(l.amount),0)::text as net,
            count(l.id)::text as entries,
            count(l.id) filter (where l.kind is null or l.kind not in ('earning','payout','adjustment','refund_charge','points','cash_commission','cash_commission_paid'))::text as "otherEntries"
       from users u
       left join ledger_entries l on l.performer_id=u.id and l.account='performer'
         and l.created_at >= ($2::date::timestamp at time zone 'Europe/Moscow')
         and l.created_at < ($3::date::timestamp at time zone 'Europe/Moscow')
      where u.id=$1::uuid and u.status='active' and u.deleted_at is null
        and ('master'=any(u.roles) or 'tow'=any(u.roles))
      group by u.id`,
    [actorId, fromDate, untilDate]);
  if (!result) throw forbidden('Финансовая статистика доступна только действующему исполнителю');
  return { fromDate, untilDate, timeZone: 'Europe/Moscow', currency: 'RUB', movements: result,
    bankReceiptConfirmed: false, expenseCoverage: 'unknown' };
}
