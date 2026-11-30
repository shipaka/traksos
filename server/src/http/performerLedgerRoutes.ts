import type { Queryable } from '../db/index.ts';
import { bad, type Router, type AuthedCtx } from './router.ts';
import { performerLedgerPeriod, performerLedgerComparison, performerLedgerOrderDetail } from '../services/performerLedgerPeriod.ts';

// Explicit date ranges; no caller-supplied account or performer identity.
export function registerPerformerLedgerRoutes(r: Router, db: Queryable) {
  r.get('/api/performer/ledger/period', ['master','tow'], (c: AuthedCtx) => {
    const allowed = new Set(['fromDate','untilDate','referenceFromDate','referenceUntilDate']);
    const seen = new Set<string>();
    c.query.forEach((_value,key)=>{
      if (!allowed.has(key) || seen.has(key))
        throw bad('bad_finance_period','Недопустимый или повторный параметр периода');
      seen.add(key);
    });
    const fromDate = c.query.get('fromDate'), untilDate = c.query.get('untilDate');
    const referenceFromDate = c.query.get('referenceFromDate'), referenceUntilDate = c.query.get('referenceUntilDate');
    if (!fromDate || !untilDate || (referenceFromDate === null) !== (referenceUntilDate === null))
      throw bad('bad_finance_period','Укажите обе границы каждого периода');
    if (referenceFromDate !== null && referenceUntilDate !== null)
      return performerLedgerComparison(db,c.user.id,{fromDate,untilDate},
        {fromDate:referenceFromDate,untilDate:referenceUntilDate});
    return performerLedgerPeriod(db,c.user.id,fromDate,untilDate);
  });
  r.get('/api/performer/ledger/period/orders', ['master','tow'], (c: AuthedCtx) => {
    const allowed = new Set(['fromDate','untilDate','afterOrderId','limit']);
    const seen = new Set<string>();
    c.query.forEach((_value,key)=>{
      if (!allowed.has(key) || seen.has(key))
        throw bad('bad_finance_period','Недопустимый или повторный параметр периода');
      seen.add(key);
    });
    const fromDate=c.query.get('fromDate'), untilDate=c.query.get('untilDate');
    const rawLimit=c.query.get('limit');
    if (!fromDate || !untilDate || (rawLimit !== null && !/^[1-9][0-9]{0,2}$/.test(rawLimit)))
      throw bad('bad_finance_period','Некорректный период или размер страницы');
    return performerLedgerOrderDetail(db,c.user.id,{fromDate,untilDate},c.query.get('afterOrderId'),
      rawLimit===null ? 50 : Number(rawLimit));
  });
}
