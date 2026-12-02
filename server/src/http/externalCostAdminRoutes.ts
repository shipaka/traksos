import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, parse, type Router, type AuthedCtx } from './router.ts';
import { readExternalCostAdmin, type ExternalCostSource } from '../services/externalCostAdminRead.ts';

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({
  accountingKey: id, serviceKey: id, currency: z.string().regex(/^[A-Z]{3}$/),
  baselineStartDay: day, baselineEndDay: day, currentStartDay: day, currentEndDay: day,
}).strict();

export function parseExternalCostQuery(query: URLSearchParams) {
  const values: Record<string, string> = Object.create(null);
  query.forEach((value, key) => {
    if (!Object.prototype.hasOwnProperty.call(schema.shape, key) ||
        Object.prototype.hasOwnProperty.call(values, key)) {
      throw bad('invalid_query', 'Недопустимый или повторный параметр.');
    }
    values[key] = value;
  });
  return parse(schema, values);
}

/** Mount only once the canonical source and its financial ACL are integrated.
 * There are deliberately no write, import, payment or threshold endpoints here.
 */
export function registerExternalCostAdminRoutes(r: Router, db: Db, source: ExternalCostSource, now?: () => Date) {
  r.get('/api/admin/external-costs/comparison', ['admin'], (c: AuthedCtx) =>
    readExternalCostAdmin(db, source, c.user, parseExternalCostQuery(c.query), now));
}
