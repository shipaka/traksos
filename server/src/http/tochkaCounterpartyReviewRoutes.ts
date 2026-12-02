import type { Db } from '../db/index.ts';
import { bad, type AuthedCtx, type Router } from './router.ts';
import { readTochkaCounterpartyReview, type TochkaCounterpartyReviewDeps } from '../services/tochkaCounterpartyReview.ts';

// Register only with an explicitly configured read-only evidence store.
// No request body or query may supply a counterparty, policy or source.
export function registerTochkaCounterpartyReviewRoutes(
  router: Router, db: Db, options?: { enabled: boolean; evidence: TochkaCounterpartyReviewDeps },
) {
  if (options?.enabled !== true || db.driver !== 'pg' || typeof options.evidence?.readGrant !== 'function') return;
  const deps = options.evidence;
  router.get('/api/admin/payments/:id/counterparty-review', ['admin'], (c: AuthedCtx) => {
    if (c.query.size || c.body != null && Object.keys(c.body).length)
      throw bad('invalid_review_request', 'Проверка использует только существующий документ');
    const header = c.req.headers.authorization;
    const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
    return readTochkaCounterpartyReview(db, c.user, c.params.id, deps, token);
  });
}
