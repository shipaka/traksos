import http from 'node:http';
import { config, isProd } from './config.ts';
import { createRegionalDemandRuntime, createRegionalDemandHostCapture } from './services/regionalDemandRuntime.ts';
import { createDb } from './db/index.ts';
import { migrate } from './db/migrate.ts';
import { createApp } from './app.ts';
import { createSms } from './providers/sms.ts';
import { sendInsuranceReminders } from './services/insuranceReminders.ts';
import { createPush } from './providers/push.ts';
import { MockProvider } from './payments/provider.ts';
import { PersistentSandboxMockProvider, prepareSandboxMockDb } from './payments/persistentSandboxMock.ts';
import { staticHandler } from './http/static.ts';
import { PublicWeatherService } from './services/publicWeather.ts';
import { attachRealtimeGateway } from './realtime/gateway.ts';

const db = await createDb(config.databaseUrl);
const applied = await migrate(db);
if (applied.length) console.log('Миграции:', applied.join(', '));

// Real acquiring/payouts are deliberately disconnected: TrakSOS chose Tochka.
// The sandbox uses the same payment interface, but persists fake state in its
// own PostgreSQL database so a restart cannot erase holds or duplicate payouts.
if (config.sandboxInstance) await prepareSandboxMockDb(db);
const payments = config.sandboxInstance
  ? new PersistentSandboxMockProvider(db, config.publicUrl)
  : new MockProvider(config.publicUrl);

const regionalDemand = createRegionalDemandRuntime(db, {
  production: isProd, sandbox: config.sandboxInstance,
  enabled: process.env.TRAKSOS_REGIONAL_DEMAND_ENABLED,
  scopesJson: process.env.TRAKSOS_REGIONAL_DEMAND_SCOPES_JSON,
});
if (regionalDemand.status === 'invalid_configuration')
  console.warn('[regional-demand] disabled: invalid deployment configuration');
const regionalCapture = createRegionalDemandHostCapture(db, regionalDemand, {
  enabled: process.env.TRAKSOS_REGIONAL_CAPTURE_ENABLED,
  intervalMs: process.env.TRAKSOS_REGIONAL_CAPTURE_INTERVAL_MS,
}, outcome => {
  if (outcome.status === 'failed' || (outcome.failedScopes ?? 0) > 0)
    console.warn('[regional-demand] capture failed', outcome);
});
if (regionalCapture.status === 'invalid_configuration')
  console.warn('[regional-demand] capture disabled: invalid deployment configuration');
const app = createApp({ db, sms: createSms(), push: createPush(), payments, regionalDemand: regionalDemand.registry });

const serveWeb = staticHandler(config.webRoot);
const publicWeather = new PublicWeatherService();
const server = http.createServer((req, res) => {
  const p = (req.url ?? '/').split('?')[0];
  if (p === '/api/public/weather' && (req.method === 'GET' || req.method === 'HEAD')) {
    // Lightweight public endpoint: never expose the Yandex key, raw upstream response or device location.
    void publicWeather.current().then(observation => {
      if (res.destroyed) return;
      res.statusCode = observation ? 200 : 503;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('cache-control', 'public, max-age=60');
      res.setHeader('x-content-type-options', 'nosniff');
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(observation ?? { available: false }));
    }).catch(() => {
      if (res.destroyed) return;
      res.statusCode = 503;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(req.method === 'HEAD' ? undefined : '{"available":false}');
    });
    return;
  }
  if (p.startsWith('/api/') || req.method !== 'GET' && req.method !== 'HEAD') return void app.handle(req, res);
  return void serveWeb(req, res);
});

// Both existing APKs and new one-use-ticket clients remain compatible.
// Legacy URL token support is a *temporary* release gate tracked by #115.
attachRealtimeGateway(server,app,db);

// Очередь вызовов: истёкшие → следующему
const timer = setInterval(() => {
  app.orders.tick().catch((e) => console.error('[tick]', e));
  app.auction.tick().catch((e) => console.error('[auction]', e));
}, 2_000);
// Check stalled order stages once per minute, separately from the two-second call queue.
const orderSlaTimer = setInterval(() => {
  void app.orderSla.tick().catch((e) => console.error('[order-sla]', e));
}, 60_000);
void app.orderSla.tick().catch((e) => console.error('[order-sla]', e));
// Recover saved no-performer inbox notifications after database storage outages
// and process restarts, independently of the two-second dispatch timer.
const noPerformerAlertsTimer = setInterval(() => {
  void app.auction.flushPendingNoPerformerAlerts()
    .catch((e) => console.error('[no-performer-alerts]', e));
}, 30_000);
void app.auction.flushPendingNoPerformerAlerts()
  .catch((e) => console.error('[no-performer-alerts]', e));
// First human response deadline, one durable overdue notification at 60 min.
// Database row locks and event uniqueness protect multi-instance operation.
const supportSlaTimer = setInterval(() => {
  app.support.tickSla().catch((e) => console.error('[support-sla]', e));
}, 30_000);
void app.support.tickSla().catch((e) => console.error('[support-sla]', e));
// Durable emergency handoff SLA: reminder and manual review only, never financial completion.
const unilateralSlaTimer=setInterval(()=>{
  void app.unilateral.tickSla().catch(e=>console.error('[unilateral-sla]',e));
},60_000);
void app.unilateral.tickSla().catch(e=>console.error('[unilateral-sla]',e));

// Background delivery is durable across restarts. Missing webhook config keeps reports
// in the internal admin queue; it never silently sends personal data externally.
const developerDeliveryTimer = setInterval(() => {
  void app.developerReportDelivery.tick().catch(() => console.error('[developer-delivery] retry scheduled'));
}, 30_000);
void app.developerReportDelivery.tick().catch(() => console.error('[developer-delivery] retry scheduled'));
// Отложенное удаление личных данных и очистка истёкших IP/телефонных
// лимитов: хранить эти технические идентификаторы бессрочно не нужно.
const housekeeping = async () => {
  await Promise.allSettled([
    app.privacy.processDeletions().catch((e) => console.error('[privacy]', e)),
    sendInsuranceReminders(db, app.notifier).catch((e) => console.error('[insurance reminders]', e)),
    db.query("delete from auth_sms_limits where bucket < now() - interval '48 hours'")
      .catch((e) => console.error('[sms-quota-cleanup]', e)),
    db.query("delete from auth_login_attempts where window_start < now() - interval '24 hours'")
      .catch((e) => console.error('[login-quota-cleanup]', e)),
    db.query("delete from realtime_ws_tickets where expires_at < now() - interval '1 minute'")
      .catch((e) => console.error('[ws-ticket-cleanup]', e)),
    db.query("delete from diagnostic_events where occurred_at < now() - interval '30 days'")
      .catch((e) => console.error('[diagnostics-cleanup]', e)),
    // GPS coordinates are sensitive; retain the minimal route evidence for
    // 30 days, not indefinitely. Future legal holds need a separate policy.
    db.query("delete from performer_route_samples where received_at < now() - interval '30 days'")
      .catch((e) => console.error('[gps-history-cleanup]', e)),
  ]);
};
const hourly = setInterval(() => { void housekeeping(); }, 3_600_000);

// Recover durable capture-intents after restart or an ambiguous bank response.
// Never repeat a previously sent capture: reconciliation uses provider GET.
const captureReconcile = () => Promise.all([
  app.payments.reconcileCaptures(),
  app.payments.reconcileCancellations(),
  app.payments.reconcileWorkCreations(),
  app.payments.reconcileCancelledHolds(),
]).catch((e) => console.error('[payment-reconciliation]', e));
const captureTimer = setInterval(() => { void captureReconcile(); }, 30_000);
void captureReconcile();

let shuttingDown = false;
server.listen(config.port, () => {
  console.log(`TrakSOS API: http://localhost:${config.port} (БД: ${db.driver})`);
  if (!shuttingDown) regionalCapture.runtime?.start();
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(timer);
    clearInterval(hourly);
    clearInterval(captureTimer);
    clearInterval(supportSlaTimer);
    clearInterval(orderSlaTimer);
    clearInterval(noPerformerAlertsTimer);
    clearInterval(unilateralSlaTimer);
    clearInterval(developerDeliveryTimer);
    server.close();
    await regionalCapture.runtime?.stop();
    await db.close();
    process.exit(0);
  });
}
