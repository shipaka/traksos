// #336: read-only technical alert endpoints. Explicit server policy required.
import { bad, type Router, type AuthedCtx } from './router.ts';
import type { Db } from '../db/index.ts';
import { TechnicalAlertAdminRead } from '../services/technicalAlertAdminRead.ts';
import type { TechnicalMetric } from '../services/technicalMetricStore.ts';

const metrics: readonly TechnicalMetric[] = ['process_rss_bytes','process_heap_used_bytes',
  'process_cpu_one_core_percent','filesystem_available_bytes','postgres_roundtrip_ms'];
function filters(query: URLSearchParams, allowMetric: boolean) {
  const keys = new Set<string>();
  for (const key of query.keys()) {
    if (keys.has(key) || (key !== 'limit' && !(allowMetric && key === 'metric')))
      throw bad('technical_invalid_filter');
    keys.add(key);
  }
  const raw = query.get('limit');
  const limit = raw === null ? 100 : Number(raw);
  if ((raw !== null && !/^[1-9][0-9]{0,2}$/.test(raw)) || limit > 200)
    throw bad('technical_invalid_limit');
  const metric = query.get('metric');
  if (metric !== null && !metrics.includes(metric as TechnicalMetric)) throw bad('technical_invalid_metric');
  return { limit, metric: metric === null ? undefined : metric as TechnicalMetric };
}
export function registerTechnicalAlertRoutes(router: Router, db: Db, now: () => Date, maxAgeMs: number) {
  if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0) throw new RangeError('invalid technical alert freshness policy');
  const reader = new TechnicalAlertAdminRead(db);
  router.get('/api/admin/technical-alerts', ['admin'], (c: AuthedCtx) => {
    const f = filters(c.query, true);
    return reader.list(c.user, now().getTime(), maxAgeMs, f.limit, f.metric);
  });
  router.get('/api/admin/technical-alerts/:seriesId', ['admin'], (c: AuthedCtx) => {
    const f = filters(c.query, false);
    return reader.detail(c.user, c.params.seriesId!, now().getTime(), maxAgeMs, f.limit);
  });
}
