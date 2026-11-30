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
import { ShutdownWork } from './http/shutdownWork.ts';
import { ReleaseReadiness } from './http/releaseReadiness.ts';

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
const work = new ShutdownWork();
// Separate from the legacy /api/health contract; this is a necessary
// preflight for a release candidate, not a substitute for smoke tests.
const readiness = new ReleaseReadiness(work, config.buildRevision, config.sandboxInstance,
  async () => (await db.one('select 1 as ok'))?.ok === 1, 2_000);
async function handleHttp(req: http.IncomingMessage, res: http.ServerResponse) {
  const p = (req.url ?? '/').split('?')[0];
  if (p === '/api/ready' && (req.method === 'GET' || req.method === 'HEAD')) {
    const result = await readiness.check();
    if (res.destroyed) return;
    res.writeHead(result.ready ? 200 : 503, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(result));
    return;
  }
  if (p === '/api/public/weather' && (req.method === 'GET' || req.method === 'HEAD')) {
    // Lightweight public endpoint: never expose the Yandex key, raw upstream response or device location.
    await publicWeather.current().then(observation => {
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
  if (p.startsWith('/api/') || req.method !== 'GET' && req.method !== 'HEAD') return await app.handle(req, res);
  return await serveWeb(req, res);
}
const server = http.createServer((req, res) => {
  const task = work.run(() => handleHttp(req, res));
  if (!task) {
    res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'connection': 'close', 'retry-after': '1', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: 'server_draining', message: 'Сервер обновляется. Повторите запрос позже.' }));
    return;
  }
  void task.catch(() => {
    if (res.destroyed) return;
    if (res.headersSent) return res.destroy();
    res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    res.end('{"error":"internal_error"}');
  });
});

// Both existing APKs and new one-use-ticket clients remain compatible.
// Legacy URL token support is a *temporary* release gate tracked by #115.
const wss = attachRealtimeGateway(server, app, db, { work });

// All periodic invocations are individually tracked so one rejected promise
// cannot hide another still-running financial or background operation.
const timers: ReturnType<typeof setInterval>[] = [];
function periodic(label: string, interval: number, fn: () => Promise<unknown>, immediate = false) {
  const tick = () => {
    const task = work.run(fn);
    if (task) void task.catch(e => console.error(label, e));
  };
  timers.push(setInterval(tick, interval));
  if (immediate) tick();
}
periodic('[tick]', 2_000, () => app.orders.tick());
periodic('[auction]', 2_000, () => app.auction.tick());
periodic('[order-sla]', 60_000, () => app.orderSla.tick(), true);
periodic('[no-performer-alerts]', 30_000, () => app.auction.flushPendingNoPerformerAlerts(), true);
periodic('[support-sla]', 30_000, () => app.support.tickSla(), true);
periodic('[unilateral-sla]', 60_000, () => app.unilateral.tickSla(), true);
periodic('[developer-delivery]', 30_000, () => app.developerReportDelivery.tick(), true);
periodic('[privacy]', 3_600_000, () => app.privacy.processDeletions());
periodic('[insurance reminders]', 3_600_000, () => sendInsuranceReminders(db, app.notifier));
periodic('[sms-quota-cleanup]', 3_600_000, () => db.query("delete from auth_sms_limits where bucket < now() - interval '48 hours'"));
periodic('[login-quota-cleanup]', 3_600_000, () => db.query("delete from auth_login_attempts where window_start < now() - interval '24 hours'"));
periodic('[ws-ticket-cleanup]', 3_600_000, () => db.query("delete from realtime_ws_tickets where expires_at < now() - interval '1 minute'"));
periodic('[diagnostics-cleanup]', 3_600_000, () => db.query("delete from diagnostic_events where occurred_at < now() - interval '30 days'"));
periodic('[gps-history-cleanup]', 3_600_000, () => db.query("delete from performer_route_samples where received_at < now() - interval '30 days'"));

// Preserve existing reconciliation (provider GET, not blind replay).
periodic('[capture-reconciliation]', 30_000, () => app.payments.reconcileCaptures(), true);
periodic('[cancellation-reconciliation]', 30_000, () => app.payments.reconcileCancellations(), true);
periodic('[creation-reconciliation]', 30_000, () => app.payments.reconcileWorkCreations(), true);
periodic('[hold-reconciliation]', 30_000, () => app.payments.reconcileCancelledHolds(), true);

server.listen(config.port, () => {
  console.log(`TrakSOS API: http://localhost:${config.port} (БД: ${db.driver})`);
  if (!shuttingDown) regionalCapture.runtime?.start();
});

// Initial budget stays below Docker's usual 10s stop grace. Revisit after
// measuring actual shutdown under load and configuring every deployment target.
const shutdownBudgetMs = 7_000;
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  work.stopAdmission();
  for (const timer of timers) clearInterval(timer);
  const deadline = setTimeout(() => {
    console.error('[shutdown_timeout]', { pending: work.pending });
    // Unknown outcomes must be recovered/reconciled by their durable owners.
    // Do not claim graceful success or close the pool beneath live work.
    process.exit(1);
  }, shutdownBudgetMs);
  try {
    const httpClosed = new Promise<void>((resolve, reject) =>
      server.close(err => err ? reject(err) : resolve()));
    for (const ws of wss.clients) ws.close(1012, 'Service restart');
    const wsClosed = new Promise<void>((resolve, reject) =>
      wss.close(err => err ? reject(err) : resolve()));
    // The regional runtime owns its completion-relative timer and in-flight capture.
    // Stop admission before waiting; drain it under the same hard process deadline.
    const regionalStopped = regionalCapture.runtime?.stop();
    const [result] = await Promise.all([work.drain(shutdownBudgetMs), httpClosed, wsClosed, regionalStopped]);
    if (!result.drained) throw new Error('Incomplete drain');
    await db.close();
    clearTimeout(deadline);
    process.exit(0);
  } catch {
    clearTimeout(deadline);
    console.error('[shutdown_failed]', { pending: work.pending });
    process.exit(1);
  }
}
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { void shutdown(); });
}
