// #336: internal admin-only read projection. Never expose delivery attempt tokens,
// provider credentials, destinations or customer data. No writes or route registration.
import type { Db, Queryable } from '../db/index.ts';
import { bad, forbidden, notFound, type AuthUser } from '../http/router.ts';
import type { TechnicalMetric } from './technicalMetricStore.ts';
import type { AlertNotice } from '../domain/technicalAlertLifecycle.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const metrics: readonly TechnicalMetric[] = ['process_rss_bytes', 'process_heap_used_bytes',
  'process_cpu_one_core_percent', 'filesystem_available_bytes', 'postgres_roundtrip_ms'];
type Stamp = string | number | null;
type SeriesRow = { series_id: string; metric: TechnicalMetric; severity: 'warning' | 'critical' | null;
  telemetry: 'initial' | 'available' | 'unknown'; last_evaluated_at_ms: Stamp; last_observed_at_ms: Stamp; sequence: string };
type NoticeRow = { sequence: string; kind: AlertNotice['kind']; severity: AlertNotice['severity']; evaluated_at_ms: string };
type DeliveryRow = { channel_id: string; sequence: string; status: 'pending' | 'sending' | 'accepted' | 'rejected' | 'unknown'; expired: boolean };
function checkLimit(limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw bad('technical_invalid_limit');
}
function checkClock(nowMs: number, maxAgeMs: number) {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0)
    throw bad('technical_invalid_clock');
}
async function requireAdmin(q: Queryable, actor: AuthUser) {
  if (actor.status !== 'active' || !actor.roles.includes('admin') || !uuid.test(actor.id)) throw forbidden();
  const user = await q.one(`SELECT id FROM users WHERE id=$1 AND status='active'
    AND deleted_at IS NULL AND 'admin'=ANY(roles)
    AND (admin_preview_until IS NULL OR admin_preview_until>now()) FOR SHARE`, [actor.id]);
  if (!user) throw forbidden();
}
const toTime = (v: Stamp) => v === null ? null : Number(v);
function project(r: SeriesRow, nowMs: number, maxAgeMs: number) {
  const at = toTime(r.last_observed_at_ms), evaluated = toTime(r.last_evaluated_at_ms);
  const freshness = r.telemetry !== 'available' || at === null || evaluated === null ||
    at > nowMs || evaluated > nowMs || nowMs - at > maxAgeMs || nowMs - evaluated > maxAgeMs
    ? 'unknown' : 'available';
  return { seriesId: r.series_id, metric: r.metric, severity: r.severity,
    telemetry: freshness, lastObservedAtMs: at, lastEvaluatedAtMs: evaluated,
    sequence: Number(r.sequence), health: freshness === 'unknown' ? 'unknown' : (r.severity ?? 'no_open_alert') };
}
const columns = 'series_id,metric,severity,telemetry,last_evaluated_at_ms,last_observed_at_ms,sequence';

export class TechnicalAlertAdminRead {
  constructor(private readonly db: Db) {}

  // Clock and freshness policy supplied by trusted server, not request parameters.
  async list(actor: AuthUser, nowMs: number, maxAgeMs: number, limit: number, metric?: TechnicalMetric) {
    checkClock(nowMs, maxAgeMs); checkLimit(limit);
    if (metric !== undefined && !metrics.includes(metric)) throw bad('technical_invalid_metric');
    return this.db.tx(async q => {
      await requireAdmin(q, actor);
      const rows = await q.query<SeriesRow>(`SELECT ${columns} FROM technical_alert_state
        WHERE ($1::text IS NULL OR metric=$1)
        ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
          last_evaluated_at_ms DESC NULLS LAST,series_id LIMIT $2`, [metric ?? null, limit + 1]);
      return { coverage: 'registered_series_only' as const, truncated: rows.length > limit,
        items: rows.slice(0, limit).map(r => project(r, nowMs, maxAgeMs)) };
    });
  }

  async detail(actor: AuthUser, seriesId: string, nowMs: number, maxAgeMs: number, limit: number) {
    checkClock(nowMs, maxAgeMs); checkLimit(limit);
    if (!uuid.test(seriesId)) throw bad('technical_invalid_series');
    return this.db.tx(async q => {
      await requireAdmin(q, actor);
      const row = await q.one<SeriesRow>(`SELECT ${columns} FROM technical_alert_state WHERE series_id=$1 FOR SHARE`, [seriesId]);
      if (!row) throw notFound();
      const notices = await q.query<NoticeRow>(`SELECT sequence,kind,severity,evaluated_at_ms FROM technical_alert_outbox
        WHERE series_id=$1 ORDER BY sequence DESC LIMIT $2`, [seriesId, limit + 1]);
      const delivery = await q.query<DeliveryRow>(`SELECT channel_id,sequence,status,
        COALESCE(status='sending' AND lease_until<=clock_timestamp(),false) AS expired
        FROM technical_alert_delivery WHERE series_id=$1
        ORDER BY sequence DESC,channel_id LIMIT $2`, [seriesId, limit + 1]);
      return { series: project(row, nowMs, maxAgeMs), noticesTruncated: notices.length > limit,
        deliveriesTruncated: delivery.length > limit,
        notices: notices.slice(0, limit).map(n => ({ sequence: Number(n.sequence), kind: n.kind, severity: n.severity, atMs: Number(n.evaluated_at_ms) })),
        deliveries: delivery.slice(0, limit).map(d => ({ channelId: d.channel_id, sequence: Number(d.sequence),
          status: d.expired ? 'unknown' : d.status, expired: d.expired })) };
    });
  }
}
