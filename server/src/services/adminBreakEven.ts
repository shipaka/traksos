import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, forbidden, type AuthUser } from '../http/router.ts';
import { breakEvenForecast } from '../domain/breakEvenForecast.ts';

const amount = z.number().int().safe().nonnegative();
const assumption = z.object({
  orders: amount, ownRevenuePerOrderMinor: amount, variableCostPerOrderMinor: amount,
}).strict();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const forecastRequest = z.object({
  forecastDays: z.number().int().min(1).max(366),
  fixedCostsMinor: amount,
  assumptions: z.object({ low: assumption, base: assumption, high: assumption }).strict(),
  observationPeriod: z.object({ from: day, toExclusive: day }).strict().optional(),
}).strict().refine(x => x.assumptions.low.orders <= x.assumptions.base.orders &&
  x.assumptions.base.orders <= x.assumptions.high.orders, { message: 'Сценарии должны идти по возрастанию числа заказов' });
export type ForecastRequest = z.infer<typeof forecastRequest>;

function dayMillis(s: string) {
  const ms = Date.parse(s + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,10) !== s || s < '2000-01-01')
    throw bad('invalid_period','Укажите действительную календарную дату.');
  return ms;
}
function validatePeriod(period: NonNullable<ForecastRequest['observationPeriod']>, now: Date) {
  const from = dayMillis(period.from), to = dayMillis(period.toExclusive);
  const todayMoscow = new Date(now.getTime() + 3*3600000).toISOString().slice(0,10);
  if (to <= from || to - from > 366*86400000 || period.toExclusive > todayMoscow)
    throw bad('invalid_period','Выберите завершённый период от 1 до 366 дней по Москве.');
}

export class AdminBreakEvenService {
  constructor(private db: Db, private now: () => Date = () => new Date()) {}
  async calculate(actor: AuthUser, input: ForecastRequest) {
    if (!actor.roles.includes('admin') || actor.status !== 'active') throw forbidden();
    return this.db.tx(async q => {
      // Preview administrators must not see the financial observation. Lock the
      // authoritative row through the entire read, not only the session claims.
      const user = await q.one<{id:string}>(`select id from users where id=$1
        and status='active' and deleted_at is null and admin_preview_until is null
        and 'admin'=any(roles) for share`,[actor.id]);
      if (!user) throw forbidden();
      const p = input.observationPeriod;
      if (p) validatePeriod(p, this.now());
      const forecast = breakEvenForecast({
        currency:'RUB', forecastDays:input.forecastDays, fixedCostsMinor:input.fixedCostsMinor,
        assumptions:input.assumptions, historical:null
      });
      // Internal postings can include mock payments, noncash adjustments, points
      // and accruals. They are NOT confirmed own revenue, bank cash or profit.
      // No joins to client/performer identity, no sums of transit accounts.
      const postings = p ? await q.query<{kind:string; amountMinor:string; count:string}>(
        `select kind, coalesce(sum(amount),0)::text as "amountMinor", count(*)::text as count
           from ledger_entries where account='platform'
           and created_at >= ($1::date::timestamp at time zone 'Europe/Moscow')
           and created_at < ($2::date::timestamp at time zone 'Europe/Moscow')
           group by kind order by kind`,[p.from,p.toExclusive]) : null;
      return {
        forecast,
        observation: p ? {
          period: p, timezone:'Europe/Moscow', source:'ledger_entries' as const,
          coverage:'unverified_internal_postings' as const,
          postings, confirmedOwnRevenueMinor:null, confirmedCostsMinor:null,
          confirmedPeriodResultMinor:null,
        } : null,
      };
    });
  }
}
