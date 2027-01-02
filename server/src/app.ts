import {techBaseReaderDirectory} from './domain/techBaseReaderDirectory.ts';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { z } from 'zod';
import type { Db } from './db/index.ts';
import { Router, parse, readBody, send, errorBody, forbidden, bad, notFound, HttpError, type Ctx, type AuthedCtx } from './http/router.ts';
import { registerTechnicalAlertRoutes } from './http/technicalAlertRoutes.ts';
import { registerTechnicalOverviewRoutes } from './http/technicalOverviewRoutes.ts';
import type { TechnicalOverviewOptions } from './services/technicalOverview.ts';
import type { TechnicalHttpMetrics } from './services/technicalHttpMetrics.ts';
import type { ProviderObserver } from './services/technicalProviderObserver.ts';
import { registerPaymentLedgerExceptionRoutes } from './http/paymentLedgerExceptionRoutes.ts';
import { registerIncidentAdminRoutes } from './http/incidentAdminRoutes.ts';
import type { IncidentDeadlinePilotStatus } from './services/incidentDeadlinePilot.ts';
import { registerStoRepairRevisionRoutes } from './http/stoRepairRevisionRoutes.ts';
import { Hub } from './realtime/hub.ts';
import type { SmsProvider } from './providers/sms.ts';
import type { PushProvider } from './providers/push.ts';
import type { PaymentProvider } from './payments/provider.ts';
import { MockProvider } from './payments/provider.ts';
import { PersistentSandboxMockProvider } from './payments/persistentSandboxMock.ts';
import { SettingsService } from './services/settings.ts';
import { Notifier } from './services/notify.ts';
import { AuthService, SELF_ROLES } from './services/auth.ts';
import { OperatorDemoAccess } from './services/operatorDemo.ts';
import { SANDBOX_ROLES, issueSandboxTicket, exchangeSandboxTicket, switchSandboxRole } from './services/sandboxTickets.ts';
import { SANDBOX_HANDOFF_PROTOCOL, assessSandboxPeerHealth } from './services/sandboxCompatibility.ts';
import { ReferralService } from './services/referral.ts';
import { financeGuide, type FinanceRole } from './domain/economicsGuide.ts';
import { techBaseAudience, techBaseDirectoryForRoles, techBaseIllustratedVersionForRoles } from './domain/techbase.ts';
import {makeTechFolderDirectory} from './domain/techBaseFolderRegistry.ts';
import { registerPublicTechBaseRoutes } from './http/publicTechBaseRoutes.ts';
import { registerTechBaseDtcDiscussionRoutes } from './http/techBaseDtcDiscussionRoutes.ts';
import { registerTechBaseDtcRoutes } from './http/techBaseDtcRoutes.ts';
import { registerMiniRepairReviewRoutes } from './http/miniRepairReviewRoutes.ts';
import { registerMiniRepairDownloadRoutes } from './http/miniRepairDownloadRoutes.ts';
import { ProfilesService } from './services/profiles.ts';
import { registerPerformerLedgerRoutes } from './http/performerLedgerRoutes.ts';
import { OrdersService } from './services/orders.ts';
import { OrderPhotosService } from './services/orderPhotos.ts';
import { EcuHandoffService } from './services/ecuHandoff.ts';
import { OrderContinuationService } from './services/orderContinuation.ts';
import { OrderSlaService } from './services/orderSla.ts';
import { ChatService } from './services/chat.ts';
import { techBaseForRoles } from './domain/techbase.ts';
import { combineTrakBotPartReferences, confirmedTechBaseParts, createTrakBotPartPlan, lookupResult } from './domain/trakbotPartLookup.ts';
import { TrakBotService } from './services/trakbot.ts';
import { DriverAirService } from './services/driverAir.ts';
import { providerReady } from './services/trakbotProvider.ts';
import { TechnicalCasesService } from './services/technicalCases.ts';
import { ReviewsService, REVIEW_TAGS } from './services/reviews.ts';
import { OffersService } from './services/offers.ts';
import { AuctionService } from './services/auction.ts';
import { DocumentsService } from './services/documents.ts';
import { AdminService } from './services/admin.ts';
import { AdminCaseCenter } from './services/adminCaseCenter.ts';
import { AdminRegistry, normalizeRegistryTags } from './services/adminRegistry.ts';
import { AdminAccessService, MANUAL_ROLES, REPORT_CATEGORIES } from './services/adminAccess.ts';
import { DeveloperReportDelivery } from './services/developerReportDelivery.ts';
import { claimFeedbackPrompt } from './services/feedbackPrompt.ts';
import { SupportService, TOPICS } from './services/support.ts';
import { registerSupportDiagnosticRoutes } from './http/supportDiagnosticRoutes.ts';
import { StatsService } from './services/stats.ts';
import { OpsService } from './services/ops.ts';
import { OnsiteService } from './services/onsite.ts';
import { ServiceCenters } from './services/service.ts';
import { NightAgreementService } from './services/stoNightAgreement.ts';
import { PgNightAgreementStore, type VersionedNightPolicy, type NightInboxOptions } from './services/stoNightAgreementPg.ts';
import { registerStoNightAgreementRoutes } from './http/stoNightAgreementRoutes.ts';
import { PublicPartnerMap } from './services/publicPartnerMap.ts';
import { FleetService } from './services/fleet.ts';
import {registerPlannedVisitIntentRoutes} from './http/plannedVisitIntentRoutes.ts';
import {registerPlannedVisitNegotiationRoutes} from './http/plannedVisitNegotiationRoutes.ts';
import {createPlannedVisitMaintenance} from './services/plannedVisitMaintenance.ts';
import {createPlannedSandboxStart} from './services/plannedSandboxStart.ts';
import { registerFleetStaffPilotRoutes } from './http/fleetStaffPilotRoutes.ts';
import { registerPlatformStaffCabinetPilotRoutes } from './http/platformStaffCabinetPilotRoutes.ts';
import { clientCalendar, performerCalendar } from './services/clientCalendar.ts';
import { registerFleetMaintenanceRoutes } from './http/fleetMaintenanceRoutes.ts';
import { VehicleServiceRequests } from './services/vehicleServiceRequests.ts';
import { PartnerFinance } from './services/partnerFinance.ts';
import { InsuranceQuoteFlow } from './services/insuranceQuoteFlow.ts';
import { PrivacyService } from './services/privacy.ts';
import { StandingService } from './services/standing.ts';
import {reviewShopFitment,resolveShopTarget} from './services/shopFitment.ts';
import {reviewArchive} from './services/shopArchive.ts';
import { ShopService, SHOP_CATEGORIES } from './services/shop.ts';
import { ShopCourierDeliveries } from './services/shopCourierDeliveries.ts';
import { ShopCatalogService } from './services/shopCatalog.ts';
import { registerShopProductGalleryRoutes } from './http/shopProductGalleryRoutes.ts';
import { registerShopBuyerPhotoRoutes } from './http/shopBuyerPhotoRoutes.ts';
import { registerShopTechnicalSpecsRoutes } from './http/shopTechnicalSpecsRoutes.ts';
import { shopTechnicalFilter } from './domain/shopTechnicalSpecs.ts';
import { ModerationService } from './services/moderation.ts';
import { UnilateralClosures } from './services/unilateralClosures.ts';
import { WarrantyClaimsService } from './services/warranty.ts';
import { WarrantyRemediationService } from './services/warrantyRemediation.ts';
import { WarrantyRecourseService } from './services/warrantyRecourse.ts';
import { checkAppealToken } from './services/auth.ts';
import { normalizePhone, sha256 } from './util.ts';
import { Raw } from './http/router.ts';
import { registerOrderPartsRecommendationRoutes } from './http/orderPartsRecommendationRoutes.ts';
import { OrderPartsRecommendations } from './services/orderPartsRecommendations.ts';
import { PaymentsService } from './payments/service.ts';
import { TochkaInvoiceClient } from './payments/tochkaInvoices.ts';
import { TochkaInvoiceWorkflow } from './payments/tochkaInvoiceWorkflow.ts';
import { estimate, isNight } from './domain/pricing.ts';
import { assertRegionalTariff, CoverageError, REGIONAL_COVERAGE_NOTE } from './domain/regionalCoverage.ts';
import { defaultSettings } from './domain/defaults.ts';
import { validStages, type VerifiedRoadEta } from './domain/progressiveSos.ts';
import { diagnosticFilters } from './domain/diagnosticFilters.ts';
import { DiagnosticWriteBudget } from './services/diagnosticWriteBudget.ts';
import { config, isProd } from './config.ts';
import { registerMasterWorkTemplateRoutes } from './http/masterWorkTemplateRoutes.ts';
import { registerMiniResearch } from './services/miniResearch.ts';
import { registerMiniSubscriptions } from './services/miniSubscriptions.ts';
import { registerMiniFounderActivation } from './services/miniFounderActivation.ts';

import { registerRoadConnectivityRoutes } from './http/roadConnectivityRoutes.ts';
import type { ConnectivityPolicy } from './services/roadConnectivityNotes.ts';

export interface Deps {
  /** Default disabled: explicit operator-approved policy required. */
  roadConnectivityPolicy?: ConnectivityPolicy;
  db: Db;
  sms: SmsProvider;
  push: PushProvider;
  payments: PaymentProvider;
  now?: () => Date;
  /** Server-controlled route ETA, never supplied by a performer or a client. */
  verifiedRoadEta?: VerifiedRoadEta;
  /** Explicit trusted monitoring freshness policy; absent keeps read endpoints disabled. */
  technicalAlertMaxAgeMs?: number;
  /** Optional process-local aggregate observer. No request identity or DB I/O. */
  technicalHttpMetrics?: TechnicalHttpMetrics;
  /** Optional aggregate observer for existing real provider lookups. */
  technicalProviderObserver?: ProviderObserver;
  /** Explicit server-owned overview configuration; absent keeps route disabled. */
  technicalOverview?: TechnicalOverviewOptions;
  /** Optional process-local read-only pilot snapshot, not global health. */
  incidentDeadlineStatus?: ()=>IncidentDeadlinePilotStatus;
  supportDiagnosticsEnabled?: boolean;
  /** Explicit server-side pilot opt-in; disabled in the existing runtime. */
  orderPartsRecommendationsEnabled?: boolean;
  /** Explicit isolated application opt-in; production entrypoint remains disabled. */
  stoRepairRevisionsEnabled?: boolean;
  /** Isolated PostgreSQL pilot only; no production caller enables this. */
  fleetStaffPilotEnabled?: boolean;
  /** Explicit isolated staff pilot, never enabled by production entrypoint. */
  platformStaffPilotEnabled?: boolean;
  /** PG-only negotiation pilot; the isolated sandbox already opts in. */
  plannedVisitPilotEnabled?: boolean;
  /** Explicit approved policy and schema attestation; absent by default. */
  stoNightAgreement?: {schemaReady:true; policy:VersionedNightPolicy; inbox?:NightInboxOptions};
}

const money = z.number().int().nonnegative();
const ROLES = ['client', 'driver', 'master', 'tow', 'service', 'insurer', 'inspection_operator', 'courier', 'moderator', 'admin'];

export function createApp(d: Deps) {
  const now = d.now ?? (() => new Date());
  const hub = new Hub();
  const settings = new SettingsService(d.db);
  const notifier = new Notifier(d.db, hub, d.push);
  const auth = new AuthService(d.db, d.sms, now, settings);
  const operatorDemo = new OperatorDemoAccess(d.db, now);
  const profiles = new ProfilesService(d.db, settings, now);
  const orders = new OrdersService(d.db, settings, notifier, now);
  const orderPhotos = new OrderPhotosService(d.db, orders);
  const ecuHandoffs = new EcuHandoffService(d.db, notifier, now);
  const continuations = new OrderContinuationService(d.db, notifier, now);
  orders.continuations = continuations;
  const payments = new PaymentsService(d.db, settings, d.payments, notifier, orders);
  // Document-only integration. Real payment capture/payout must remain in the
  // existing financial system until separately approved and bank-reconciled.
  const tochkaInvoiceWorkflow = config.tochkaInvoices.enabled && !config.sandboxInstance
    ? new TochkaInvoiceWorkflow(d.db, new TochkaInvoiceClient(
        config.tochkaInvoices.token,
        config.tochkaInvoices.customerCode,
        config.tochkaInvoices.accountId, fetch, d.technicalProviderObserver))
    : null;
  const requireTochkaInvoice = () => {
    if (!tochkaInvoiceWorkflow)
      throw new HttpError(403, 'tochka_disabled', 'Выставление счетов через Точку пока не подключено');
    return tochkaInvoiceWorkflow;
  };

  orders.payments = payments;
  const auction = new AuctionService(d.db, settings, notifier, orders, now, d.verifiedRoadEta);
  orders.auction = auction;
  profiles.onUnavailable = async (userId) => {
    // Release both invitations and bids atomically; Db.tx retries a fully
    // rolled-back deadlock. Notifications and subsequent dispatch stay outside.
    const released = await d.db.tx(q => orders.release(q, userId, null));
    await orders.afterRelease(released);
  };
  const chat = new ChatService(d.db, settings, notifier, orders);
  const trakbot = new TrakBotService(d.db);
  const driverAir = new DriverAirService(d.db, now);
  const technicalCases = new TechnicalCasesService(d.db);
  const reviews = new ReviewsService(d.db, settings, orders, userId => notifier.live([userId], { type: 'rating_changed' }));
  const onsite = new OnsiteService(d.db, notifier, orders);
  const offers = new OffersService(d.db, notifier, now, settings);
  const documents = new DocumentsService(d.db, notifier, settings, now);
  const admin = new AdminService(d.db, notifier, orders, payments, profiles, settings, now);
  const adminCases = new AdminCaseCenter(d.db);
  const adminRegistry = new AdminRegistry(d.db);
  const adminAccess = new AdminAccessService(d.db, now);
  const developerReportDelivery = new DeveloperReportDelivery(d.db);
  const support = new SupportService(d.db, notifier, orders, now);
  const stats = new StatsService(d.db, now);
  const ops = new OpsService(d.db, now);
  const orderSla = new OrderSlaService(d.db, orders, notifier, now);
  orders.ops = ops;
  const centers = new ServiceCenters(d.db, notifier, settings, support, now);
  const publicPartnerMap = new PublicPartnerMap(d.db);
  const referral = new ReferralService(d.db, settings, notifier, now);
  referral.ledger = payments.ledger.bind(payments);
  orders.referral = referral;
  centers.referral = referral;
  const fleet = new FleetService(d.db, notifier, orders);
  const vehicleRequests = new VehicleServiceRequests(d.db);
  const partnerFinance = new PartnerFinance(d.db);
  const insuranceFlow = new InsuranceQuoteFlow(d.db);
  const privacy = new PrivacyService(d.db, notifier, now);
  const standing = new StandingService(d.db, now, settings);
  const shop = new ShopService(d.db, notifier, settings);
  const deliveries = new ShopCourierDeliveries(d.db, notifier);
  const partCatalog = new ShopCatalogService(d.db, settings);
  const moderation = new ModerationService(d.db, notifier, reviews, now, d.sms);
  const unilateral = new UnilateralClosures(d.db, orders, notifier, moderation, now);
  const warranty = new WarrantyClaimsService(d.db, notifier, now);
  const warrantyRemediation = new WarrantyRemediationService(d.db, notifier, now);
  const warrantyRecourse = new WarrantyRecourseService(d.db, notifier, now);
  // Споры — в очередь модератора: из суммы заявки, из сверки работ, из ремонта в сервисе
  orders.onDispute = (p) => moderation.open({ kind: 'dispute', title: p.title, text: p.text, openedBy: p.userId, targetId: p.targetId, orderId: p.orderId, priority: 1 });
  support.onDispute = async (p) => {
    if (!p.orderId) return;
    const o = await d.db.one<any>('select number, performer_id from orders where id=$1', [p.orderId]);
    return moderation.open({ kind: 'dispute', title: `${p.topic} · заявка №${o?.number ?? ''}`, text: p.text, openedBy: p.userId, targetId: o?.performer_id ?? null, orderId: p.orderId, ticketId: p.ticketId, priority: 1 });
  };
  centers.onDispute = (p) => moderation.open({ kind: 'dispute', title: p.title, text: p.text, openedBy: p.userId, targetId: p.targetId, bookingId: p.bookingId, ticketId: p.ticketId, priority: 1 });

  const r = new Router();
  if (d.technicalOverview !== undefined)
    registerTechnicalOverviewRoutes(r, d.db, now, d.technicalOverview);
  if (d.technicalAlertMaxAgeMs !== undefined)
    registerTechnicalAlertRoutes(r, d.db, now, d.technicalAlertMaxAgeMs);
  // Explicit opt-in; absence or malformed configuration leaves the library unavailable.
  const masterWorkTemplatesEnabled = d.db.driver === 'pg' && process.env.TRAKSOS_MASTER_WORK_TEMPLATES_ENABLED === 'true';
  if (masterWorkTemplatesEnabled) registerMasterWorkTemplateRoutes(r,d.db);
  const plannedVisitPilotEnabled=registerPlannedVisitIntentRoutes(r,d.db,config.sandboxInstance||d.plannedVisitPilotEnabled===true,now);
  registerPlannedVisitNegotiationRoutes(r,d.db,orders,plannedVisitPilotEnabled,now,settings,offers,config.sandboxInstance);
  const plannedVisitMaintenance=createPlannedVisitMaintenance(d.db,notifier,now,plannedVisitPilotEnabled);
  const plannedSandboxStart=createPlannedSandboxStart(d.db,orders,offers,now,config.sandboxInstance);
  const fleetStaffPilotEnabled=registerFleetStaffPilotRoutes(r,d.db,d.fleetStaffPilotEnabled===true,notifier);
  const platformStaffPilotEnabled=registerPlatformStaffCabinetPilotRoutes(r,d.db,d.platformStaffPilotEnabled===true,notifier);
  const roadConnectivityRegistered=registerRoadConnectivityRoutes(r,d.db,d.roadConnectivityPolicy,now);
  const roadConnectivitySharingRegistered=roadConnectivityRegistered&&d.roadConnectivityPolicy?.shareWithPerformer===true;
  if (d.stoRepairRevisionsEnabled === true) registerStoRepairRevisionRoutes(r, d.db);
  const stoNightAgreement=!config.sandboxInstance&&d.db.driver==='pg'&&d.stoNightAgreement?.schemaReady===true
    ?new NightAgreementService(new PgNightAgreementStore(d.db,d.stoNightAgreement.policy,d.stoNightAgreement.inbox)):null;
  if(stoNightAgreement)registerStoNightAgreementRoutes(r,{enabled:true,service:stoNightAgreement});
  registerMiniResearch(r,d.db);
  registerMiniSubscriptions(r,d.db);
  registerMiniFounderActivation(r,d.db,process.env,()=>config.sandboxInstance);
  // Public network coverage is opt-in, stationary-only and actually verified.
  // All existing entries default to private; no current mobile performer GPS.
  r.get('/api/public/partner-map', false, (c: Ctx) => publicPartnerMap.list(c.query.get('need')));
  r.put('/api/service/public-map', ['service'], (c: AuthedCtx) => {
    const b = parse(z.object({ enabled:z.boolean() }), c.body);
    return publicPartnerMap.visibility(c.user,b.enabled);
  });
  // Curated official source links only. No specialist documents are returned
  // to a client even when the caller changes ?audience=master manually.
  r.get('/api/techbase', true, (c: AuthedCtx) => {
    const allowed = techBaseAudience(c.user.roles);
    if (!allowed.length) throw forbidden();
    const requested = c.query.get('audience');
    if (requested && !['driver', 'master'].includes(requested))
      throw bad('audience', 'Неизвестный раздел ТехБазы');
    if (requested && !allowed.includes(requested as 'driver' | 'master'))
      throw forbidden();
    return { audiences: allowed, documents: techBaseReaderDirectory(c.user.roles, requested ?? undefined) };
  });
  r.get('/api/techbase/structure',true,(c:AuthedCtx)=>{
    const audience=parse(z.enum(['driver','master']),c.query.get('audience'));
    if([...c.query.keys()].some(key=>key!=='audience')||c.query.getAll('audience').length!==1)
      throw bad('audience','Укажите один раздел ТехБазы');
    if(!techBaseAudience(c.user.roles).includes(audience))throw forbidden();
    return {audience,...makeTechFolderDirectory(techBaseDirectoryForRoles(c.user.roles,audience))};
  });
  r.get('/api/techbase/materials/:id/:version', true, (c: AuthedCtx) => {
    const audience=parse(z.enum(['driver','master']),c.query.get('audience'));
    if(!techBaseAudience(c.user.roles).includes(audience))throw forbidden();
    const id=parse(z.string().regex(/^[a-z0-9][a-z0-9-]{0,95}$/),c.params.id);
    const version=parse(z.string().regex(/^r[1-9][0-9]{0,5}$/),c.params.version);
    const material=techBaseIllustratedVersionForRoles(c.user.roles,audience,id,version);
    if(!material)throw notFound('Материал этой версии недоступен');
    return material;
  });
  registerPublicTechBaseRoutes(r);
  const dtcDiscussionFixture=process.env.NODE_ENV==='test'&&process.env.TRAKSOS_DTC_DISCUSSION_FIXTURE==='1'&&d.db.driver==='pg';
  registerTechBaseDtcRoutes(r,d.db,dtcDiscussionFixture);
  registerMiniRepairReviewRoutes(r);
  registerMiniRepairDownloadRoutes(r,process.env,()=>config.sandboxInstance);
  const staff = ['admin', 'moderator'];
  const performerRoles = ['master', 'tow', 'service'];

  // Privacy-minimal operational journal. Read/download is restricted to administrators.
  // Retention is enforced on each write and read (also when no separate cron is running).
  // Provisional response budget; actual DB work is capped at two concurrent attempts.
  const diagnosticWriteBudget = new DiagnosticWriteBudget(250, 2);
  const purgeDiagnostics = async () => {
    await d.db.query("delete from diagnostic_events where occurred_at < now() - interval '30 days'");
  };
  r.get('/api/admin/diagnostics', ['admin'], async (c: AuthedCtx) => {
    const { status, category, since, until, requestId, limit } = diagnosticFilters(c.query);
    await purgeDiagnostics();
    const rows = await d.db.query(
      `select request_id, occurred_at, category, method, path, status, code
       from diagnostic_events
       where ($1::integer is null or status=$1)
         and ($2::text is null or category=$2)
         and ($3::timestamptz is null or occurred_at >= $3)
         and ($4::timestamptz is null or occurred_at <= $4)
         and ($5::uuid is null or request_id=$5)
       order by occurred_at desc limit $6`,
      [status, category, since, until, requestId, limit]);
    return { rows, retentionDays: 30 };
  });

  // Служебное ----------------------------------------------------------------
  r.get('/api/health', false, async () => ({ ok: true, db: (await d.db.one('select 1 as ok'))?.ok === 1, time: now(), sandbox: config.sandboxInstance, buildRevision: config.buildRevision, sandboxHandoffVersion: SANDBOX_HANDOFF_PROTOCOL }));

  // Isolated fake-data demo access: NEVER returns a real auth token or AuthUser.
  // Codes are issued only by the explicitly confirmed SSH utility on the VPS.
  r.post('/api/public/demo/unlock', false, async (c: Ctx) => {
    const body = parse(z.object({ code:z.string().length(10) }), c.body);
    return operatorDemo.redeem(body.code);
  });
  r.post('/api/public/demo/check', false, async (c: Ctx) => {
    const body = parse(z.object({ token:z.string().min(1).max(128) }), c.body);
    if (!await operatorDemo.verify(body.token))
      throw new HttpError(401, 'demo_expired', 'Временный доступ истёк. Создайте новый код через SSH.');
    return { ok:true };
  });

  // Full-fidelity sandbox: independent deployment/database, but exactly the
  // same production handlers and React screens. This is NOT an impersonation on
  // the primary database. The single-use handoff contains no real user records.
  const sandboxStatus = async () => {
    if (config.sandboxInstance || !config.sandboxUrl || config.sandboxSharedSecret.length < 32 ||
        (isProd && config.buildRevision === 'unknown'))
      return { enabled: false, reason: 'Тестовый сервер ещё не настроен' };
    try {
      // Allow sandbox to move ahead of production only when the stable, signed
      // one-time ticket protocol matches and the isolated DB is healthy.
      const response = await fetch(config.sandboxUrl + '/api/health', {
        method:'GET', cache:'no-store', signal:AbortSignal.timeout(4000),
      });
      if (!response.ok)
        return { enabled:false, reason:'Тестовый сервер или его отдельная база недоступны' };
      return assessSandboxPeerHealth(await response.json(), config.buildRevision);
    } catch {
      return { enabled:false, reason:'Тестовый сервер сейчас недоступен' };
    }
  };
  r.get('/api/admin/sandbox/status', ['admin'], sandboxStatus);
  r.post('/api/admin/sandbox/ticket', ['admin'], async (c: AuthedCtx) => {
    const status = await sandboxStatus();
    if (!status.enabled)
      throw new HttpError(503, 'sandbox_not_ready', status.reason ?? 'Полноценный тестовый сервер пока не подключён');
    const b = parse(z.object({ role: z.enum(SANDBOX_ROLES) }), c.body);
    const ticket = issueSandboxTicket(b.role, config.sandboxSharedSecret, now().getTime(), config.publicUrl + '/#/admin/test-center');
    return { entryUrl: config.sandboxUrl + '/#/sandbox-enter?ticket=' + encodeURIComponent(ticket), role: b.role };
  });
  r.post('/api/sandbox/exchange', false, async (c: Ctx) => {
    // This endpoint must NEVER issue sessions on the primary database.
    if (!config.sandboxInstance) throw notFound();
    const b = parse(z.object({ ticket: z.string().min(20).max(1300) }), c.body);
    return exchangeSandboxTicket(b.ticket, config.sandboxSharedSecret, d.db, now().getTime());
  });
  // One supervised Work/browser session can inspect all *fictitious* accounts
  // on this separately deployed server without logging in repeatedly.
  // Non-supervisor sessions, including a switched-admin session, cannot switch.
  r.post('/api/sandbox/switch-role', true, (c: AuthedCtx) => {
    if (!config.sandboxInstance) throw notFound();
    const b = parse(z.object({ role:z.enum(SANDBOX_ROLES) }).strict(), c.body);
    return switchSandboxRole(d.db, bearer(c.req) ?? '', b.role, now().getTime());
  });

  // Вход ---------------------------------------------------------------------
  r.post('/api/auth/code', false, (c: Ctx) => {
    if (config.sandboxInstance) throw new HttpError(403, 'sandbox_auth_disabled', 'Тестовые пользователи входят только через администратора');
    const b = parse(z.object({ phone: z.string(), purpose: z.enum(['register','reset']).optional(),
      accountType: z.enum(['owner','driver','master','tow','service','master_service','insurer']).optional() }), c.body);
    return auth.requestCode(b.phone, c.ip, b.purpose ?? 'register', b.accountType);
  });
  r.post('/api/auth/login', false, (c: Ctx) => {
    if (config.sandboxInstance) throw new HttpError(403, 'sandbox_auth_disabled', 'Тестовые пользователи входят только через администратора');
    const b = parse(z.object({ phone: z.string(), password: z.string().min(1).max(128), device: z.string().max(200).optional(), newPassword: z.string().min(1).max(128).optional() }), c.body);
    return auth.loginPassword(b.phone, b.password, b.device, c.ip, b.newPassword);
  });
  // Known-password rotation requires the active bearer and never contacts SMS.
  r.post('/api/auth/change-password', true, (c: AuthedCtx) => {
    if (config.sandboxInstance) throw new HttpError(403, 'sandbox_auth_disabled', 'Тестовые пользователи не могут менять пароль');
    const b = parse(z.object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(1).max(128),
    }), c.body);
    return auth.changePassword(c.user, b.currentPassword, b.newPassword, bearer(c.req)!);
  });
  r.post('/api/auth/verify', false, async (c: Ctx) => {
    if (config.sandboxInstance) throw new HttpError(403, 'sandbox_auth_disabled', 'Тестовые пользователи входят только через администратора');
    const b = parse(z.object({ phone: z.string(), code: z.string().min(4).max(6), role: z.enum(SELF_ROLES).optional(),
      device: z.string().max(200).optional(), accountType: z.enum(['owner','driver','master','tow','service','master_service','insurer']).optional(),
      password: z.string().max(128).optional(), purpose: z.enum(['register','reset']).optional(),
      acceptOffers: z.boolean().optional(), ref: z.string().max(20).optional() }), c.body);
    const r = await auth.verify(b.phone, b.code, b.role, b.device, b.accountType, b.password, b.purpose ?? 'register');
    // Вход по приглашению: код из ссылки привязывается только к новому номеру
    if (b.ref) await referral.attach(r.user as any, b.ref).catch(() => false);
    // Галочка «Согласен с офертой» на экране входа — записываем согласие на действующие редакции
    if (b.acceptOffers) await offers.acceptCurrent(r.user as any, c.ip);
    return r;
  });
  // Short-lived one-use WebSocket ticket: long-lived login token stays in a
  // regular authorized POST header, never in the /ws URL of current clients.
  r.post('/api/auth/realtime-ticket', true, (c: AuthedCtx) =>
    auth.issueRealtimeTicket(bearer(c.req)!));

  r.post('/api/auth/logout', true, async (c: AuthedCtx) => {
    // Closing/minimizing the app never calls logout and never changes availability.
    // Explicit sign-out must not leave a performer discoverable without any call token.
    const activePerformer = await profiles.performer(c.user.id);
    if (activePerformer?.line_status === 'on_job')
      throw bad('active_job', 'Завершите текущую заявку перед выходом из аккаунта');
    if (activePerformer && ['online', 'on_call', 'busy'].includes(activePerformer.line_status))
      await profiles.setLine(c.user.id, { lineStatus: 'offline' });
    // Do not deliver sensitive order/location notifications to a signed-out device.
    // Other logged-in devices re-register their push token on next app launch.
    const sessionHash = sha256(bearer(c.req)!);
    await d.db.query('delete from push_tokens where user_id=$1 and (session_token_hash=$2 or session_token_hash is null)',
      [c.user.id, sessionHash]);
    await auth.logout(bearer(c.req)!);
    return { ok: true };
  });

  // Профиль ------------------------------------------------------------------
  const profileWithTemplateCapability = async (c: AuthedCtx) => {
    const baseProfile = await profiles.me(c.user);
    const profile = {...baseProfile,...(fleetStaffPilotEnabled?{fleetStaffPilotEnabled:true}:{}),...(platformStaffPilotEnabled?{platformStaffPilotEnabled:true}:{}),...(plannedVisitPilotEnabled&&c.user.roles.some(role=>role==='client'||role==='driver')?{plannedVisitPilotEnabled:true}:{}),...(plannedVisitPilotEnabled&&((c.user.roles.includes('client')&&!c.user.roles.includes('driver')&&!c.user.owner_id)||c.user.roles.some(role=>role==='master'||role==='tow'))?{plannedVisitNegotiationEnabled:true}:{})};
    if (!masterWorkTemplatesEnabled || !c.user.roles.includes('master') || profile.performer?.kind !== 'master') return profile;
    const eligible = await d.db.one("select id from users where id=$1 and status='active' and 'master'=any(roles) and deleted_at is null and delete_requested_at is null and admin_preview_until is null",[c.user.id]);
    return eligible ? {...profile,masterWorkTemplatesEnabled:true} : profile;
  };
  r.get('/api/me', true, profileWithTemplateCapability);
  r.patch('/api/me', true, async (c: AuthedCtx) => {
    await profiles.updateMe(c.user.id, parse(z.object({
      name: z.string().min(1).max(100).optional(), companyName: z.string().max(200).nullish(), companyInn: z.string().nullish(),
      edoOperator: z.string().max(50).nullish(), edoId: z.string().max(100).nullish(),
      expectedEdo: z.object({edoOperator:z.string().max(50).nullable().optional(),edoId:z.string().max(100).nullable().optional()}).strict().optional(),
    }), c.body));
    return profileWithTemplateCapability(c);
  });
  r.post('/api/me/push-token', true, async (c: AuthedCtx) => {
    const b = parse(z.object({ provider: z.enum(['rustore', 'web']), token: z.string().min(10).max(4096) }), c.body);
    const sessionHash = sha256(bearer(c.req)!);
    await d.db.tx(async (q) => {
      // Same physical phone must never receive notifications for an old account.
      // Serialize token ownership even when an app switches accounts concurrently.
      await q.query('select pg_advisory_xact_lock(hashtext($1))', ['push:' + b.provider + ':' + b.token]);
      // Authentication at HTTP entry is not enough: the session may have
      // been revoked while this request waited for the device lock.
      const activeSession = await q.one(
        `select s.token_hash from sessions s join users u on u.id=s.user_id
          where s.token_hash=$1 and s.user_id=$2 and s.expires_at>now()
            and u.status='active' and u.deleted_at is null
            and (u.admin_preview_until is null or u.admin_preview_until>now())
          for share of s,u`, [sessionHash,c.user.id]);
      if (!activeSession) throw forbidden('Сессия больше не действует');
      await q.query('delete from push_tokens where provider=$1 and token=$2', [b.provider, b.token]);
      await q.query(`insert into push_tokens(user_id, provider, token, session_token_hash)
                     values ($1,$2,$3,$4)`, [c.user.id, b.provider, b.token, sessionHash]);
    });
    return { ok: true };
  });
  r.get('/api/me/notifications', true, async (c: AuthedCtx) => {
    // Stable descending keyset pagination; the cursor is only a boundary, never an identity.
    const rawBefore = c.query.get('before');
    const rawLimit = c.query.get('limit');
    const validPositiveInteger = (raw: string) => /^[1-9][0-9]*$/.test(raw) && Number.isSafeInteger(Number(raw));
    if (rawBefore !== null && (!validPositiveInteger(rawBefore) || Number(rawBefore) > 2147483647))
      throw bad('bad_notification_cursor', 'Неверный курсор уведомлений');
    if (rawLimit !== null && (!validPositiveInteger(rawLimit) || Number(rawLimit) > 100))
      throw bad('bad_notification_limit', 'Размер страницы должен быть от 1 до 100');
    const limit = rawLimit === null ? 100 : Number(rawLimit);
    const before = rawBefore === null ? null : Number(rawBefore);
    const unread = (await d.db.one<{ n: number }>(
      'select count(*)::int n from notifications where user_id=$1 and read_at is null', [c.user.id]))!.n;
    const rows = await d.db.query(
      `select id::int as id, kind, body, data, created_at, read_at, title
         from notifications where user_id=$1${before === null ? '' : ' and id < $3'}
         order by id desc limit $2`,
      before === null ? [c.user.id, limit + 1] : [c.user.id, limit + 1, before]);
    const items = rows.slice(0, limit);
    return { unread, items, nextBefore: rows.length > limit ? items[items.length - 1].id : null };
  });
  r.post('/api/me/notifications/:id/read', true, async (c: AuthedCtx) => {
    const id=Number(c.params.id);
    if (!Number.isSafeInteger(id) || id<=0) throw bad('bad_notification_id','Неверный номер уведомления');
    // User identity comes only from authenticated context, never from the body.
    const read=await d.db.one<{id:number;read_at:string}>(
      'update notifications set read_at=now() where id=$1 and user_id=$2 and read_at is null returning id,read_at',
      [id,c.user.id]);
    if (read) return {ok:true,id,readAt:read.read_at};
    // Same-user retry is idempotent; a foreign or missing notification is invisible.
    const previous=await d.db.one<{read_at:string|null}>(
      'select read_at from notifications where id=$1 and user_id=$2',[id,c.user.id]);
    if (!previous) throw notFound('Уведомление не найдено');
    return {ok:true,id,readAt:previous.read_at};
  });
  r.post('/api/me/notifications/read', true, async (c: AuthedCtx) => {
    await d.db.query('update notifications set read_at=now() where user_id=$1 and read_at is null', [c.user.id]);
    return { ok: true };
  });
  // Поддержка
  // Warranty is separate from a price dispute. No payment, replacement
  // order or performer penalty is triggered by filing or by a staff finding.
  r.get('/api/warranty-claims', true, (c: AuthedCtx) => warranty.mine(c.user));
  r.get('/api/orders/:id/warranty-claims', true, (c: AuthedCtx) =>
    warranty.forOrder(c.user,c.params.id));
  r.post('/api/orders/:id/warranty-claims', true, (c: AuthedCtx) => {
    const p=parse(z.object({
      defect:z.string().trim().min(10).max(2000),
      requestedRemedy:z.enum(['rework','alternative','partial_refund','full_refund','assessment']),
      evidence:z.string().trim().max(2000).optional(),
    }),c.body);
    return warranty.open(c.user,c.params.id,p);
  });
  r.get('/api/warranty-claims/:id', true, (c: AuthedCtx) =>
    warranty.view(c.user,c.params.id));
  r.post('/api/warranty-claims/:id/evidence', true, (c: AuthedCtx) =>
    warranty.addEvidence(c.user,c.params.id,
      parse(z.object({note:z.string().trim().min(5).max(2000)}),c.body).note));
  r.post('/api/warranty-claims/:id/respond', true, (c: AuthedCtx) => {
    const p=parse(z.object({
      position:z.enum(['offer_rework','contest_fault','needs_evidence','unavailable']),
      note:z.string().trim().min(10).max(2000),
    }),c.body);
    return warranty.respond(c.user,c.params.id,p.position,p.note);
  });
  r.post('/api/warranty-claims/:id/appeal', true, (c: AuthedCtx) =>
    warranty.appeal(c.user,c.params.id,
      parse(z.object({reason:z.string().trim().min(20).max(2000)}),c.body).reason));
  r.get('/api/admin/warranty-claims', staff, (c: AuthedCtx) =>
    warranty.queue(c.user,c.query.get('status')??undefined));
  r.post('/api/admin/warranty-claims/:id/review', staff, (c: AuthedCtx) =>
    warranty.beginReview(c.user,c.params.id));
  r.post('/api/admin/warranty-claims/:id/decide', staff, (c: AuthedCtx) => {
    const p=parse(z.object({
      decision:z.enum(['not_fault','repair_by_original','repair_by_alternative',
        'partial_refund','full_refund','needs_external_review']),
      note:z.string().trim().min(20).max(3000),
    }),c.body);
    return warranty.decide(c.user,c.params.id,p.decision,p.note);
  });

  // Nonbillable corrective work is distinct from a paid SOS order.
  r.get('/api/warranty-claims/:id/remedies', true,
    (c: AuthedCtx) => warrantyRemediation.forClaim(c.user,c.params.id));
  r.get('/api/warranty-remedies/:id', true,
    (c: AuthedCtx) => warrantyRemediation.view(c.user,c.params.id));
  r.post('/api/admin/warranty-claims/:id/remedies', ['admin'], (c: AuthedCtx) => {
    const p=parse(z.object({
      performerId:z.string().uuid(),budgetKopecks:money.max(100_000_000),
      task:z.string().trim().min(10).max(2000),
    }),c.body);
    return warrantyRemediation.offer(c.user,c.params.id,p);
  });
  r.post('/api/warranty-remedies/:id/client-approval', true, (c: AuthedCtx) =>
    warrantyRemediation.clientApproval(c.user,c.params.id,
      parse(z.object({approve:z.boolean()}),c.body).approve));
  r.post('/api/warranty-remedies/:id/respond', performerRoles, (c: AuthedCtx) =>
    warrantyRemediation.respond(c.user,c.params.id,
      parse(z.object({accept:z.boolean()}),c.body).accept));
  r.post('/api/warranty-remedies/:id/report', performerRoles, (c: AuthedCtx) =>
    warrantyRemediation.reportDone(c.user,c.params.id,
      parse(z.object({report:z.string().trim().min(10).max(2000)}),c.body).report));
  r.post('/api/warranty-remedies/:id/confirm', true, (c: AuthedCtx) =>
    warrantyRemediation.clientConfirm(c.user,c.params.id));
  r.post('/api/admin/warranty-remedies/:id/record-expense', ['admin'], (c: AuthedCtx) => {
    const p=parse(z.object({
      amountKopecks:money.positive().max(100_000_000),
      bankReference:z.string().trim().min(5).max(120),
      transferredAt:z.string().datetime({offset:true}),
    }),c.body);
    return warrantyRemediation.recordPlatformExpense(c.user,c.params.id,p);
  });

  // Legal/financial recourse: documentation and voluntary receipts ONLY.
  // Never linked to automatic payouts, holds, fines or third-party balances.
  r.get('/api/admin/warranty-finance/summary', ['admin'],
    (c: AuthedCtx) => warrantyRecourse.financialSummary(c.user));
  r.get('/api/warranty-recourse', true, (c: AuthedCtx) =>
    warrantyRecourse.mine(c.user));
  r.get('/api/warranty-recourse/:id', true, (c: AuthedCtx) =>
    warrantyRecourse.view(c.user,c.params.id));
  r.post('/api/admin/warranty-expenses/:expenseId/recourse', ['admin'],
    (c: AuthedCtx) => {
      const p=parse(z.object({
        amountKopecks:money.positive().max(100_000_000),
        contractualBasis:z.string().trim().min(20).max(2000),
        evidenceSummary:z.string().trim().min(20).max(2000),
      }),c.body);
      return warrantyRecourse.open(c.user,c.params.expenseId,p);
    });
  r.post('/api/warranty-recourse/:id/respond', true, (c: AuthedCtx) => {
    const p=parse(z.object({
      position:z.enum(['acknowledged','contested']),
      note:z.string().trim().min(20).max(2000),
    }),c.body);
    return warrantyRecourse.respond(c.user,c.params.id,p.position,p.note);
  });
  r.post('/api/admin/warranty-recourse/:id/review', staff,
    (c: AuthedCtx) => {
      const p=parse(z.object({
        outcome:z.enum(['documented_for_review','insufficient_basis','external_legal_review']),
        note:z.string().trim().min(20).max(2000),
      }),c.body);
      return warrantyRecourse.review(c.user,c.params.id,p.outcome,p.note);
    });
  r.post('/api/admin/warranty-recourse/:id/withdraw', ['admin'],
    (c: AuthedCtx) => warrantyRecourse.withdraw(c.user,c.params.id,
      parse(z.object({note:z.string().trim().min(20).max(2000)}),c.body).note));
  r.post('/api/admin/warranty-recourse/:id/record-received', ['admin'],
    (c: AuthedCtx) => {
      const p=parse(z.object({
        amountKopecks:money.positive().max(100_000_000),
        bankReference:z.string().trim().min(5).max(120),
        receivedAt:z.string().datetime({offset:true}),
      }),c.body);
      return warrantyRecourse.recordReceived(c.user,c.params.id,p);
    });

  // Driver air has isolated storage; private TrakBot and order chats remain separate.
  r.get('/api/air/messages', true, (c: AuthedCtx) =>
    driverAir.list(c.user, Number(c.query.get('after') ?? 0)));
  r.get('/api/air/send-receipts/:requestId', true, (c: AuthedCtx) =>
    driverAir.sendReceipt(c.user,parse(z.string().uuid(),c.params.requestId)));
  r.post('/api/air/messages', true, (c: AuthedCtx) => {
    const data=parse(z.object({body:z.string().min(1).max(400),requestId:z.string().uuid().optional()}),c.body);
    return driverAir.post(c.user,data.body,data.requestId);
  });
  r.post('/api/admin/air/bot', ['admin'], (c: AuthedCtx) =>
    driverAir.setBot(c.user, parse(z.object({enabled:z.boolean()}),c.body).enabled));
  r.post('/api/admin/air/messages/:id/hide', staff, (c: AuthedCtx) =>
    driverAir.hide(c.user,c.params.id));

  // Private TrakBot never writes into driver air, order or support chats.

  r.delete('/api/trakbot/messages', true, (c: AuthedCtx) => trakbot.clearHistory(c.user));
  r.get('/api/trakbot/messages', true, async (c: AuthedCtx) => ({
    ...(await trakbot.history(c.user,c.query.get('before')??undefined)),
    aiAvailable: providerReady({
      enabled: config.trakbot.llmEnabled,
      apiKey: config.trakbot.llmApiKey,
      model: config.trakbot.llmModel,
      transport: config.trakbot.llmTransport === 'local' ? 'local' : 'api',
      localUrl: config.trakbot.llmLocalUrl,
    }),
    aiQuota: config.trakbot.llmEnabled ? await trakbot.aiQuota(c.user) : null,
    aiTransport: config.trakbot.llmTransport === 'local' ? 'local' : 'api',
  }));
  r.post('/api/trakbot/parts/lookup', true, async (c: AuthedCtx) => {
    if (!c.user.roles.some(role=>role==='client'||role==='driver')) throw forbidden();
    const body = parse(z.object({
      query:z.string().trim().min(2).max(240),
      make:z.string().trim().max(60).optional(),
      model:z.string().trim().max(60).optional(),
      year:z.number().int().min(1980).max(2100).optional(),
    }).strict(), c.body);
    const plan=createTrakBotPartPlan(body);
    if(plan.clarify)return lookupResult('clarify',plan.clarify);
    const ent=plan.intent;
    if(ent.kind!=='article'&&ent.kind!=='part-name')return lookupResult('clarify','Уточните название или артикул.');
    const tech=confirmedTechBaseParts(techBaseForRoles(c.user.roles,'driver'),plan,body.year);
    const reference=ent.kind==='article'?await partCatalog.reviewedExactArticle(ent.article):
      (await partCatalog.search(ent.searchQuery??ent.label,'all')).items;
    const items=combineTrakBotPartReferences(tech,reference,ent.kind==='article'?ent.article:undefined);
    if(!items.length)return lookupResult('not_found',
      'В доступных справочниках ничего не нашли. Проверьте маркировку, модель и год. Наличие не проверено.');
    const message = items.every(i=>i.referenceOnly)
      ? 'Номера найдены в справочнике. Совместимость с вашей машиной, наличие и цена не подтверждены.'
      : 'Есть подтверждённые справочные позиции для указанной модели. Для установки сверьте комплектацию и маркировку. Наличие не проверено.';
    return lookupResult('match',message,items);
  });
  r.post('/api/trakbot/answer', true, (c: AuthedCtx) => {
    const body = parse(z.object({
      message: z.string().min(1).max(700),
      allowAiProcessing: z.boolean().optional().default(false),
      vehicle: z.object({
        make: z.string().max(60).optional(),
        model: z.string().max(60).optional(),
        ecu: z.string().max(60).optional(),
        year: z.number().int().min(1980).max(2100).optional(),
      }).optional().default({}),
    }), c.body);
    return trakbot.reply(c.user, body.message, body.vehicle, body.allowAiProcessing);
  });
  // Phase-one routes are only reachable in an explicitly enabled test environment.
  if(dtcDiscussionFixture)registerTechBaseDtcDiscussionRoutes(r,d.db);
  // Repair experience is private to verified specialists until an admin approves it.
  r.get('/api/tech/repair-cases', true, (c: AuthedCtx) =>
    technicalCases.approved(c.user, c.query.get('q') ?? ''));
  const repairCaseSchema = z.object({
      make: z.string().min(2).max(60),
      model: z.string().max(80).optional(),
      productionYear: z.number().int().min(1980).max(2100).optional(),
      ecu: z.string().max(80).optional(),
      code: z.string().max(35).optional(),
      symptoms: z.string().min(15).max(2000),
      checksPerformed: z.string().min(15).max(2000),
      verifiedFix: z.string().min(15).max(2000),
      provenanceNote: z.string().max(800).optional(),
    });
  r.post('/api/tech/repair-cases', true, (c: AuthedCtx) =>
    technicalCases.submit(c.user, parse(repairCaseSchema, c.body)));
  r.post('/api/tech/repair-cases/retryable', true, (c: AuthedCtx) => {
    const {requestId,...data}=parse(repairCaseSchema.extend({requestId:z.string().uuid()}),c.body);
    return technicalCases.submit(c.user,data,requestId);
  });
  r.get('/api/admin/tech/repair-cases', ['admin'], (c: AuthedCtx) =>
    technicalCases.pending(c.user));
  r.post('/api/admin/tech/repair-cases/:id/review', ['admin'], (c: AuthedCtx) => {
    const data = parse(z.object({ approve: z.boolean(), note: z.string().max(1000).default('') }), c.body);
    return technicalCases.decide(c.user, c.params.id, data.approve, data.note);
  });
  r.get('/api/tech/codes', ['master','service','admin','moderator'], (c: AuthedCtx) =>
    trakbot.expertLookup(c.user, c.query.get('q') ?? ''));
  r.get('/api/support/technical-capability',true,async(c:AuthedCtx)=>{
    if(c.query.toString()!=='')throw bad('invalid_technical_report_query');
    if(d.supportDiagnosticsEnabled!==true||d.db.driver!=='pg'||c.user.status!=='active')return {enabled:false};
    const live=await d.db.one(`select id from users where id=$1 and status='active'
      and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[c.user.id]);
    return {enabled:!!live};
  });
  if(d.supportDiagnosticsEnabled===true&&d.db.driver==='pg'){
    registerSupportDiagnosticRoutes(r,d.db);
    r.post('/api/support/technical-report',true,(c:AuthedCtx)=>{
      if(c.query.toString()!=='')throw bad('invalid_technical_report_query');
      return support.openTechnicalReport(c.user,c.body);
    });
  }
  r.post('/api/support/feedback-visit', true, (c: AuthedCtx) => {
    if (c.user.status !== 'active' || c.user.roles.some(role => role === 'admin' || role === 'moderator'))
      return { show: false };
    return claimFeedbackPrompt(d.db, c.user.id, now());
  });
  r.post('/api/support/suggestions', true, (c: AuthedCtx) => {
    const { text, reportKey } = parse(z.object({
      text: z.string().trim().min(3).max(2000), reportKey: z.string().uuid()
    }).strict(), c.body);
    return support.open(c.user, { topic: 'Предложение по TrakSOS', text, suggestionKey: reportKey });
  });
  r.get('/api/support/topics', false, () => TOPICS);
  r.get('/api/support', true, (c: AuthedCtx) => support.mine(c.user));
  r.post('/api/support', true, (c: AuthedCtx) => support.open(c.user, parse(z.object({
    topic: z.string().min(2).max(80), text: z.string().min(1).max(2000), orderId: z.string().uuid().optional(), ledgerEntryId: z.number().int().positive().optional(), deliveryId: z.string().uuid().optional(),
  }), c.body)));
  r.get('/api/support/page', true, (c: AuthedCtx) => {
    const p=parse(z.object({status:z.enum(['open','closed']).default('open'),
      page:z.coerce.number().int().min(1).max(1000000).default(1),
      q:z.string().regex(/^\d{0,10}$/).default(''),
      overdue:z.enum(['0','1']).default('0')}),
      {status:c.query.get('status')??undefined,page:c.query.get('page')??undefined,
       q:c.query.get('q')??undefined,overdue:c.query.get('overdue')??undefined});
    return support.page(c.user,false,p.status,p.page,p.q,p.overdue==='1');
  });
  r.get('/api/support/:id', true, (c: AuthedCtx) => support.thread(c.user, c.params.id, d.supportDiagnosticsEnabled === true));
  r.post('/api/support/:id/messages', true, (c: AuthedCtx) => support.post(c.user, c.params.id, parse(z.object({ body: z.string().min(1).max(2000) }), c.body).body));
  r.post('/api/support/:id/message-attempts', true, (c: AuthedCtx) => {
    const input=parse(z.object({body:z.string().min(1).max(2000),attemptId:z.string().uuid()}),c.body);
    return support.postAttempt(c.user,c.params.id,input.body,input.attemptId);
  });
  r.post('/api/support/:id/close', true, (c: AuthedCtx) => support.close(c.user, c.params.id));
  r.get('/api/live', true, () => stats.live());
  r.get('/api/admin/stats', ['admin'], (c: AuthedCtx) => stats.overview(Math.min(365, Math.max(1, Number(c.query.get('days') ?? 30)))));

  // Stalled stages are incidents, not automatic fault findings or financial charges.
  r.get('/api/admin/order-sla', ['admin'], (c: AuthedCtx) =>
    orderSla.report(parse(z.coerce.number().int().min(1).max(365), c.query.get('days') ?? '30')));
  r.put('/api/admin/order-sla/:id/review', ['admin'], (c: AuthedCtx) => {
    const b = parse(z.object({ state:z.enum(['investigating','confirmed','excused']),
      note:z.string().trim().min(10).max(1200) }),c.body);
    return orderSla.review(c.user,c.params.id,b.state,b.note);
  });

  // Operational demand analysis does not overwrite or hide any order.
  // Do not pass NaN, Infinity or fractional query filters to a SQL time
  // window: clients should receive a useful 400 rather than a Postgres 500.
  const demandFilter = (raw: string | null, defaultValue: number, min: number, max: number) => {
    if (raw === null) return defaultValue;
    const n=Number(raw);
    if (!raw.trim() || !Number.isSafeInteger(n))
      throw bad('bad_demand_filter','Укажите целое число дней или минут');
    return Math.min(max,Math.max(min,n));
  };
  r.get('/api/admin/demand', ['admin'], (c: AuthedCtx) =>
    ops.demand(demandFilter(c.query.get('days'),7,1,365),
      demandFilter(c.query.get('wait'),15,5,240)));
  r.put('/api/admin/demand/:id/review', ['admin'], (c: AuthedCtx) => {
    const b=parse(z.object({state:z.enum(['open','investigating','resolved']),
      note:z.string().max(1200)}),c.body);
    return ops.review(c.user,c.params.id,b.state,b.note);
  });
  r.get('/api/admin/announcements', ['admin'], () => ops.announcements(undefined,true));
  r.post('/api/admin/announcements', ['admin'], (c: AuthedCtx) =>
    ops.publish(c.user,parse(z.object({
      audience:z.enum(['master','tow','service','all_workers']),
      service:z.enum(['electric','diag','air','autonomy','tyre','hydraulics','tow','consult','ecu']).nullish(),
      title:z.string().trim().min(3).max(140),body:z.string().trim().min(3).max(3000),
      startsAt:z.string().datetime(),endsAt:z.string().datetime(),published:z.boolean(),
    }),c.body)));
  r.get('/api/worker/announcements', performerRoles, (c: AuthedCtx) => {
    const audience = c.query.get('audience');
    const service = c.query.get('service');
    if (audience !== null && audience !== 'master' && audience !== 'tow' && audience !== 'service')
      throw bad('bad_audience','Неизвестная аудитория');
    if (audience !== null && !c.user.roles.includes(audience))
      throw forbidden('Нет доступа к аудитории');
    if (service !== null && !['electric','diag','air','autonomy','tyre','hydraulics','tow','consult','ecu'].includes(service))
      throw bad('bad_service','Неизвестный тип услуги');
    return ops.workerAnnouncements(c.user,audience,service);
  });
  r.put('/api/admin/announcements/:id/status', ['admin'], (c:AuthedCtx) => {
    const b=parse(z.object({published:z.boolean()}),c.body);
    return ops.setAnnouncementPublished(c.user,c.params.id,b.published);
  });
  r.get('/api/worker/commission-campaigns', performerRoles, () => ops.activeCampaigns());
  r.post('/api/admin/announcements/:id/notify', ['admin'],
    (c:AuthedCtx)=>ops.notifyAnnouncement(c.user,c.params.id,notifier));
  r.get('/api/admin/commission-campaigns', ['admin'], () => ops.campaigns());
  r.put('/api/admin/commission-campaigns/:id/status', ['admin'], (c:AuthedCtx) => {
    const b=parse(z.object({enabled:z.boolean()}),c.body);
    return ops.setCampaignEnabled(c.user,c.params.id,b.enabled);
  });
  r.post('/api/admin/commission-campaigns', ['admin'], (c: AuthedCtx) =>
    ops.campaign(c.user,parse(z.object({
      // Only paid dispatch services: ECU is a stationary handoff and
      // consultation has its own separate fee, not a worker campaign.
      service:z.enum(['electric','diag','air','autonomy','tyre','hydraulics','tow']).nullish(),
      // Promotions only reduce the approved 5% worker commission;
      // 100% here could silently replace the ordinary fee on new orders.
      commissionPct:z.number().min(0).max(5),
      startsAt:z.string().datetime(),endsAt:z.string().datetime(),
      enabled:z.boolean(),reason:z.string().trim().min(3).max(500),
    }),c.body)));

  r.get('/api/admin/support', staff, (c: AuthedCtx) => support.queue(c.query.get('status') === 'closed' ? 'closed' : 'open'));
  r.get('/api/admin/support/page', staff, (c: AuthedCtx) => {
    const p=parse(z.object({status:z.enum(['open','closed']).default('open'),
      page:z.coerce.number().int().min(1).max(1000000).default(1),
      q:z.string().regex(/^\d{0,10}$/).default(''),
      overdue:z.enum(['0','1']).default('0'),
      assignment:z.enum(['all','mine','unassigned']).default('all'),
      assigneeName:z.string().trim().max(120).default('')}),
      {status:c.query.get('status')??undefined,page:c.query.get('page')??undefined,
       q:c.query.get('q')??undefined,overdue:c.query.get('overdue')??undefined,
       assignment:c.query.get('assignment')??undefined,assigneeName:c.query.get('assigneeName')??undefined});
    return support.page(c.user,true,p.status,p.page,p.q,p.overdue==='1',p.assignment,p.assigneeName);
  });
  r.get('/api/me/referral', true, (c: AuthedCtx) => {
    const invitedPage = parse(z.coerce.number().int().min(0).max(100000), c.query.get('invitedPage') ?? '0');
    return referral.mine(c.user, invitedPage);
  });
  // Only the actor's own financial conditions: never expose an executor's fee
  // through the client-facing pricing API or the economics explanation.
  r.get('/api/me/economics', true, async (c: AuthedCtx) => {
    const role = c.query.get('role') as FinanceRole | null;
    const options: Record<FinanceRole,boolean> = {
      owner: c.user.roles.includes('client') && !c.user.owner_id,
      driver: c.user.roles.includes('driver') || !!c.user.owner_id,
      master: c.user.roles.includes('master'),
      tow: c.user.roles.includes('tow'),
      service: c.user.roles.includes('service'),
      insurer: c.user.roles.includes('insurer'),
      inspection: c.user.roles.includes('inspection_operator'),
      moderator: c.user.roles.includes('moderator'),
      admin: c.user.roles.includes('admin'),
    };
    const selected = role ?? (c.user.roles.includes('driver')||c.user.owner_id?'driver':
      c.user.roles.includes('client')?'owner':
      c.user.roles.includes('master')?'master':
      c.user.roles.includes('tow')?'tow':
      c.user.roles.includes('service')?'service':
      c.user.roles.includes('insurer')?'insurer':
      c.user.roles.includes('inspection_operator')?'inspection':
      c.user.roles.includes('admin')?'admin':'moderator');
    if (!options[selected]) throw forbidden('Экономика чужого кабинета недоступна');
    return financeGuide(await settings.all(),selected);
  });
  r.get('/api/me/offers', true, (c: AuthedCtx) => offers.status(c.user));
  r.post('/api/offers/:id/accept', true, (c: AuthedCtx) => offers.accept(c.user, c.params.id, c.ip));
  r.get('/api/offers/current/:audience', false, async (c: Ctx) => (await offers.current(c.params.audience)) ?? null);
  r.get('/api/offers/:id', false, (c: Ctx) => offers.byId(c.params.id));

  // Гараж --------------------------------------------------------------------
  const vehicleSchema = z.object({ brand: z.string().min(1).max(50), model: z.string().max(50).optional(), year: z.number().int().min(1960).max(2100).optional(),
    plate: z.string().max(15).optional(), trailerPlate: z.string().max(15).optional(), requestId: z.string().uuid().optional(),
    vin: z.string().trim().toUpperCase().regex(/^[A-HJ-NPR-Z0-9]{17}$/,'VIN — 17 символов без I, O и Q').nullable().optional() });
  registerFleetMaintenanceRoutes(r,d.db);
  r.get('/api/vehicles', true, (c: AuthedCtx) => profiles.vehicles(c.user));
  r.get('/api/vehicles/create-receipts/:requestId', true, (c: AuthedCtx) =>
    profiles.vehicleCreateReceipt(c.user,parse(z.string().uuid(),c.params.requestId)));
  r.post('/api/vehicles', true, (c: AuthedCtx) => profiles.addVehicle(c.user, parse(vehicleSchema, c.body)));
  // These fields already exist in migration 032; never require them for SOS
  // or mutate a customer's registered vehicle as a driver.
  r.patch('/api/vehicles/:id/details', true, (c: AuthedCtx) =>
    profiles.updateVehicleDetails(c.user,c.params.id,parse(z.object({
      vin: z.string().trim().toUpperCase().regex(/^[A-HJ-NPR-Z0-9]{17}$/,'VIN — 17 символов без I, O и Q').nullable().optional(),
      engine: z.string().trim().max(80).nullable().optional(),
      configurationNotes: z.string().trim().max(500).nullable().optional(),
    }).strict(),c.body)));
  r.get('/api/vehicles/:id/history', true, (c: AuthedCtx) => profiles.vehicleHistory(c.user, c.params.id, z.coerce.number().int().min(1).max(1000).parse(c.query.get('page')??'1')));
  r.delete('/api/vehicles/:id', true, async (c: AuthedCtx) => (await profiles.removeVehicle(c.user, c.params.id), { ok: true }));
  r.post('/api/vehicles/:id/driver', true, (c: AuthedCtx) => profiles.assignDriver(c.user, c.params.id, parse(z.object({ phone: z.string().nullable() }), c.body).phone));

  // Исполнитель --------------------------------------------------------------
  const brandLevel = z.enum(['excellent', 'good', 'last_resort', 'refuse']);
  // Same contracts for the legacy single-section APIs and the atomic screen save.
  const performerProfileSchema = z.object({
    kind: z.enum(['master', 'tow', 'service', 'ecu']), name: z.string().min(1).max(100).optional(),
    specialties: z.array(z.enum(['electric', 'diag', 'air', 'autonomy', 'tyre', 'hydraulics', 'consult'])).max(10).optional(),
    brands: z.record(z.string().max(40), brandLevel).optional(), tier: z.enum(['eco', 'comfort', 'pro']).optional(),
    callOutPrice: money.nullish(), hourPrice: money.nullish(), kmRate: money.nullish(), prepMinutes: z.number().int().min(0).max(60).optional(),
    acceptsGroup: z.boolean().optional(), taxStatus: z.enum(['self_employed', 'ip']).nullish(), inn: z.string().nullish(),
    car: z.object({ brand: z.string().max(50), color: z.string().max(30).optional(), plate: z.string().max(15) }).nullish(),
    cars: z.array(z.object({ brand: z.string().min(1).max(50), color: z.string().max(30).optional(), plate: z.string().min(1).max(15) })).max(3).optional(),
  });
  const performerExtrasSchema = z.object({
    weekendPct: z.number().int().min(0).max(100).optional(), nightPct: z.number().int().min(0).max(100).optional(),
    holidayPct: z.number().int().min(0).max(100).optional(), waitRate: z.number().int().min(0).max(1_000_000).nullable().optional(),
    prepay: z.enum(['never', 'low', 'always']).optional(), vacation: z.boolean().optional(),
    stock: z.array(z.string().max(40)).max(20).optional(),
    takes: z.array(z.enum(['tractor', 'semitrailer', 'coupling', 'truck12', 'bus', 'special'])).max(6).optional(),
    towType: z.enum(['partial', 'break', 'crane']).optional(), maxMass: z.number().min(1).max(100).nullable().optional(), prepAck: z.boolean().optional(),
    ring: z.boolean().optional(),
    // Баллы: гасить ли ими комиссию и сколько максимум с одной заявки (копейки, null — сколько можно)
    pointsAuto: z.boolean().optional(), pointsMax: money.nullable().optional(),
  });
  r.get('/api/performer/profile', true, (c: AuthedCtx) => profiles.performer(c.user.id));
  r.put('/api/performer/profile', true, (c: AuthedCtx) =>
    profiles.upsertPerformer(c.user, parse(performerProfileSchema, c.body)));
  // The profile remains authoritative. Send only a private invalidation hint
  // after successful writes, never a status or profile snapshot to other users.
  const availabilityChanged = (userId: string) => notifier.live([userId], { type: 'performer_availability_changed' });
  r.put('/api/performer/extras', performerRoles, async (c: AuthedCtx) => {
    const body = parse(performerExtrasSchema, c.body);
    const result = await profiles.setExtras(c.user.id, body);
    if (body.vacation !== undefined) availabilityChanged(c.user.id);
    return result;
  });
  // Profile matching and its presentation/conditions now commit in one transaction.
  // A failure to save either half must roll back the entire request.
  r.put('/api/performer/request-settings', performerRoles, async (c: AuthedCtx) => {
    const body = parse(z.object({
      profile: performerProfileSchema,
      extras: performerExtrasSchema,
      expectedTow:z.record(z.string().max(40),z.unknown()).refine(v=>Object.keys(v).length<=10).optional(),
    }).strict(), c.body);
    const result = await profiles.upsertPerformer(c.user, body.profile, body.extras,body.expectedTow);
    if (body.extras.vacation !== undefined) availabilityChanged(c.user.id);
    return result;
  });
  r.put('/api/performer/schedule', performerRoles, async (c: AuthedCtx) => {
    const t = z.string().regex(/^\d{2}:\d{2}$/);
    const day = z.boolean();
    const result = await profiles.setSchedule(c.user.id, parse(z.object({
      on: z.boolean(), from: t, to: t, phoneTo: t,
      days: z.object({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day }),
    }), c.body));
    availabilityChanged(c.user.id);
    return result;
  });
  r.get('/api/performer/ledger', performerRoles, (c: AuthedCtx) => profiles.ledger(c.user.id));
  registerPerformerLedgerRoutes(r, d.db);
  r.post('/api/performer/line', performerRoles, async (c: AuthedCtx) => {
    const b = parse(z.object({
      lineStatus: z.enum(['online', 'on_call', 'busy', 'offline']).optional(), busyUntil: z.string().datetime().nullish(), paused: z.boolean().optional(),
    }), c.body);
    if (b.lineStatus === 'online') await offers.requirePerformer(c.user);
    const result = await profiles.setLine(c.user.id, b);
    if (b.lineStatus !== undefined || b.paused !== undefined) availabilityChanged(c.user.id);
    return result;
  });
  r.post('/api/performer/location', performerRoles, async (c: AuthedCtx) => {
    const b = parse(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), sampledAt:z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional() }), c.body);
    const receipt = await profiles.setLocationReceipt(c.user.id, b.lat, b.lng,b.sampledAt);
    if (!receipt) return { ok: true, accepted: false };
    // Клиенту в заявке — только точка, прошедшая проверку скачков
    const active = await orders.gpsBroadcastRecipients(c.user.id,receipt);
    for (const o of active) {
      hub.send([o.client_id,o.driver_id], { type: 'performer_location', orderId: o.id, performerId: c.user.id,
        receivedAt: receipt.toISOString(), lat: b.lat, lng: b.lng });
    }
    return { ok: true, accepted:true, receivedAt:receipt.toISOString() };
  });
  // Проверка: фото документов и машины
  r.get('/api/performer/documents', true, (c: AuthedCtx) => documents.mine(c.user));
  r.post('/api/performer/documents', true, (c: AuthedCtx) => documents.upload(c.user, parse(z.object({
    kind: z.string().max(20), dataUrl: z.string().max(7_000_000), takenAt: z.string().datetime().optional(),
  }), c.body)));
  r.post('/api/performer/documents/submit', true, (c: AuthedCtx) => documents.submit(c.user));
  r.delete('/api/performer/documents/confidential', true, (c: AuthedCtx) => documents.deleteConfidential(c.user));
  r.get('/api/documents/:id/file', true, async (c: AuthedCtx) => {
    const f = await documents.file(c.user, c.params.id);
    return new Raw(f.mime, f.body);
  });
  r.get('/api/performer/incoming', performerRoles, (c: AuthedCtx) => orders.incoming(c.user));
  r.get('/api/performer/balance', performerRoles, (c: AuthedCtx) => payments.balance(c.user.id));

  // Цены ---------------------------------------------------------------------
  r.get('/api/pricing', false, async (c: Ctx) => {
    // A price conflict can originate on another replica before this cache expires.
    const all = await settings.all(c.query.get('refresh') === 'consult' ? d.db : undefined);
    return { zones: all.pricing.zones, tiers: all.pricing.tiers, consult: all.pricing.consult, towBase: all.pricing.towBase, nightNow: isNight(all.pricing, now()), payments: await payments.methods(),
      clientFeePct: all.fees.clientFeePct, reviewTags: REVIEW_TAGS, cancelScale: all.cancel.scale,
      serviceReferralDiscountPct: all.fees.serviceReferralDiscountPct,
      billingStep: Number(all.pricing.billingStepMinutes ?? 60) };
  });
  r.post('/api/pricing/estimate', false, async (c: Ctx) => {
    const b = parse(z.object({ service: z.string(), tier: z.enum(['eco', 'comfort', 'pro']).default('eco'), zoneId: z.string(),
      regionId: z.enum(['spb', 'lo', 'other']).optional(), city: z.string().max(120).optional(),
      address: z.string().max(300).optional(), lat: z.number().optional(), lng: z.number().optional(),
      night: z.boolean().optional(), group: z.boolean().default(false) }), c.body);
    const p = await settings.get('pricing');
    try {
      assertRegionalTariff(b);
      const price = estimate(p, { ...b, night: b.night ?? isNight(p, now()) });
      return { ...price, provisional: b.service !== 'consult',
        coverageNote: b.service === 'consult' ? null : REGIONAL_COVERAGE_NOTE };
    } catch (e) {
      if (e instanceof CoverageError) throw bad(e.code, e.message);
      throw bad('bad_zone', (e as Error).message);
    }
  });

  // Free technical referral to a verified stationary ECU shop.
  // NOT the legacy ECU call-out, and no online payment/hold is created here.
  r.get('/api/ecu/station', ['master'], (c: AuthedCtx) => ecuHandoffs.station(c.user));
  r.put('/api/ecu/station', ['master'], (c: AuthedCtx) => {
    const b=parse(z.object({
      publicName:z.string().trim().min(3).max(120),
      address:z.string().trim().min(8).max(300),
    }),c.body);
    return ecuHandoffs.saveStation(c.user,b.publicName,b.address);
  });
  r.get('/api/admin/ecu/stations', ['admin'], () => ecuHandoffs.stationQueue());
  r.post('/api/admin/ecu/stations/:id/verify', ['admin'], (c: AuthedCtx) =>
    ecuHandoffs.verifyStation(c.user,c.params.id,
      parse(z.object({approved:z.boolean()}),c.body).approved));
  // Non-billable recommendation; owner controls new search and contract.
  r.get('/api/orders/:id/continuations', true,
    (c: AuthedCtx) => continuations.list(c.user,c.params.id));
  r.post('/api/orders/:id/continuations', performerRoles, (c: AuthedCtx) => {
    const b=parse(z.object({
      target:z.enum(['tow','sto','master','ecu']),
      summary:z.string().trim().min(12).max(1000),
    }),c.body);
    return continuations.propose(c.user,c.params.id,b.target,b.summary);
  });
  r.post('/api/orders/:id/continuations/:recommendationId/decision', true,
    (c: AuthedCtx) => continuations.decide(c.user,c.params.id,
      c.params.recommendationId,parse(z.object({approve:z.boolean()}),c.body).approve));
  r.post('/api/orders/:id/ecu-handoff', true, (c: AuthedCtx) => {
    const b=parse(z.object({
      summary:z.string().trim().min(10).max(1400),
      recommendationId:z.string().uuid().optional(),
    }),c.body);
    return ecuHandoffs.open(c.user,c.params.id,b.summary,b.recommendationId);
  });
  r.get('/api/orders/:id/ecu-handoff', true, (c: AuthedCtx) =>
    ecuHandoffs.byOrder(c.user,c.params.id));
  r.get('/api/ecu/handoffs', ['master'], (c: AuthedCtx) => ecuHandoffs.inbox(c.user));
  r.get('/api/ecu/handoffs/page', ['master'], (c:AuthedCtx)=>{
    const b=parse(z.object({view:z.enum(['active','history']).default('active'),page:z.coerce.number().int().min(1).max(1000000).default(1)}),
      {view:c.query.get('view')??undefined,page:c.query.get('page')??undefined});
    return ecuHandoffs.inboxPage(c.user,b.view,b.page);
  });
  r.get('/api/ecu/handoffs/:id', true, (c: AuthedCtx) =>
    ecuHandoffs.detail(c.user,c.params.id));
  r.post('/api/ecu/handoffs/:id/quote', ['master'], (c: AuthedCtx) => {
    const b=parse(z.object({
      diagnosisPrice:z.number().int().min(100).max(100_000_000),
      explanation:z.string().trim().min(10).max(1000),
    }),c.body);
    return ecuHandoffs.quote(c.user,c.params.id,b.diagnosisPrice,b.explanation);
  });
  r.post('/api/ecu/handoffs/:id/choose', true, (c: AuthedCtx) => {
    const b=parse(z.object({
      quoteId:z.string().uuid(),version:z.number().int().min(1),
      price:z.number().int().min(100).max(100_000_000),agree:z.literal(true),
    }),c.body);
    return ecuHandoffs.choose(c.user,c.params.id,b.quoteId,b.version,b.price,b.agree);
  });
  r.post('/api/ecu/handoffs/:id/close', true, (c: AuthedCtx) =>
    ecuHandoffs.close(c.user,c.params.id,parse(z.object({
      reason:z.string().trim().min(10).max(1000),
    }),c.body).reason));
  r.post('/api/ecu/handoffs/:id/notes', true, (c: AuthedCtx) => {
    const b=parse(z.object({body:z.string().trim().min(2).max(1500),requestId:z.string().uuid().optional()}),c.body);
    return ecuHandoffs.note(c.user,c.params.id,b.body,b.requestId);
  });

  // Заявки -------------------------------------------------------------------
  r.post('/api/orders', true, async (c: AuthedCtx) => {
    if (!c.user.roles.some((r) => ['client', 'driver'].includes(r))) throw forbidden('Для заявки нужен отдельный клиентский аккаунт');
    await offers.requireClient(c.user);
    return orders.create(c.user, parse(z.object({
    service: z.string(), isSos: z.boolean().optional(), problem: z.string().max(40).optional(), description: z.string().max(1000).optional(),
    address: z.string().max(300).optional(), lat: z.number().optional(), lng: z.number().optional(), zoneId: z.string().default('phone'), regionId: z.enum(['spb', 'lo', 'other']).optional(), city: z.string().max(120).optional(),
    tier: z.enum(['eco', 'comfort', 'pro']).optional(), vehicleId: z.string().uuid().optional(), garageTrailerId:z.string().uuid().optional(), brand: z.string().max(40).optional(),
    model: z.string().max(40).optional(), year: z.number().int().min(1950).max(2100).optional(),
    groupTrip: z.boolean().optional(), night: z.boolean().optional(), paymentMethod: z.enum(['cash', 'online', 'invoice']).optional(),
    expectedConsultPrice: money.positive().safe().optional(),
    destination: z.string().max(300).optional(), cargo: z.enum(['tractor', 'semitrailer', 'coupling', 'truck12', 'bus', 'special']).optional(),
    loaded: z.enum(['empty', 'loaded', 'adr']).optional(), driverOnSite: z.boolean().optional(), fromConsult: z.string().uuid().optional(),
    continueFrom: z.string().uuid().optional(), parallelWith: z.string().uuid().optional(),
     recommendationId: z.string().uuid().optional(),
    parallelConsent: z.boolean().optional(), parallelCallOut: money.optional(),
    preferredPerformerId: z.string().uuid().optional(),
    verifiedOnly: z.boolean().optional(),
    site: z.object({
      place: z.enum(['parking', 'yard', 'plant', 'road']).optional(), pass: z.enum(['none', 'onsite', 'ahead']).optional(),
      meet: z.string().max(60).optional(), state: z.enum(['free', 'loading', 'other_work']).optional(),
      road: z.object({
        highway: z.string().trim().max(80).optional(), km: z.number().min(0).max(15000).optional(),
        direction: z.string().trim().max(100).optional(), side: z.enum(['right','left','unknown']).optional(),
      }).optional(),
      when: z.enum(['now', 'today', 'tomorrow']).optional(), time: z.string().max(20).optional(),
    }).optional(),
  }), c.body), typeof c.headers['idempotency-key'] === 'string'
      ? c.headers['idempotency-key'] : undefined);
  });
  r.get('/api/performer/standing', performerRoles, (c: AuthedCtx) => standing.standing(c.user));
  r.get('/api/performer/nearby', performerRoles, (c: AuthedCtx) => standing.nearby(c.user));
  r.get('/api/masters-nearby', true, (c: AuthedCtx) => {
    const q = c.query; const num = (x: string | null) => (x == null || x === '' || !Number.isFinite(Number(x)) ? undefined : Number(x));
    const service = q.get('service') ?? 'electric';
    if (!/^[a-z]{2,12}$/.test(service)) throw bad('bad_service', 'Нет такой услуги');
    const sort=q.get('sort')??'recommended';
    if(!['recommended','near','cheap','brand','fast'].includes(sort))
      throw bad('bad_sort','Неизвестный порядок поиска мастеров');
    return standing.mastersNearby(c.user, { service, lat: num(q.get('lat')), lng: num(q.get('lng')), brand: q.get('brand') ?? undefined,
      verifiedOnly: q.get('verifiedOnly') === '1', sortBy:sort as 'recommended'|'near'|'cheap'|'brand'|'fast' });
  });
  r.post('/api/orders/:id/part', true, (c: AuthedCtx) => onsite.part(c.user, c.params.id, parse(z.object({ mode: z.enum(['wait', 'resume', 'return', 'tow']) }), c.body).mode));

  // Магазин ---------------------------------------------------------------------
  const productSchema = z.object({
    category: z.string().max(20).optional(), name: z.string().min(2).max(120).optional(), spec: z.string().max(200).nullable().optional(),
    description: z.string().max(2000).nullable().optional(), price: z.number().int().min(0).max(100_000_000).optional(),
    stock: z.number().int().min(0).max(100_000).nullable().optional(), leadDays: z.number().int().min(0).max(90).optional(),
    isKit: z.boolean().optional(), active: z.boolean().optional(), sort: z.number().int().min(0).max(10_000).optional(),
    photoDataUrl: z.string().max(2_100_000).nullable().optional(),
    brand: z.string().max(80).nullable().optional(), article: z.string().max(100).nullable().optional(),
    searchTerms: z.string().max(400).nullable().optional(),
  });
  r.get('/api/legal', false, () => settings.get('legal'));
  // The legacy full catalog endpoint remains for older APK versions. New clients
  // request light configuration then load only one page of products at a time.
  r.get('/api/shop', true, (c: AuthedCtx) => shop.catalog(c.query.get('light') === '1'));
  const shopTarget=(c:AuthedCtx)=>resolveShopTarget(d.db,c.user,c.query,id=>centers.booking(c.user,id));
  // A scoped lookup can await the supplier for several seconds. The session,
  // driver assignment or booking's vehicle may change during that await.
  // Recheck the same ACL and exact target before returning private fitments.
  const checkedShopRead=async<T>(c:AuthedCtx,read:(target:Awaited<ReturnType<typeof shopTarget>>)=>Promise<T>)=>{
    const target=await shopTarget(c);
    const result=await read(target);
    if(target){
      const currentUser=await auth.authenticate(bearer(c.req));
      if(!currentUser||currentUser.id!==c.user.id)
        throw new HttpError(401,'unauthorized','Войдите по номеру телефона');
      const currentTarget=await shopTarget({...c,user:currentUser});
      if(!currentTarget||currentTarget.kind!==target.kind||currentTarget.id!==target.id)
        throw new HttpError(409,'shop_target_changed','Выбранная техника изменилась. Повторите подбор.');
    }
    return result;
  };
  r.post('/api/admin/shop/archive',['admin'],(c:AuthedCtx)=>reviewArchive(d.db,c.user,c.body,SHOP_CATEGORIES));
  r.post('/api/admin/shop/fitments',['admin'],(c:AuthedCtx)=>reviewShopFitment(d.db,c.user,c.body));
  r.get('/api/shop/availability',true,async(c:AuthedCtx)=>{
    const ids=parse(z.array(z.string().uuid()).min(1).max(24),(c.query.get('ids')??'').split(','));
    return shop.availability(ids,await shopTarget(c));
  });
  r.get('/api/shop/search', true, async (c: AuthedCtx) => {
    const optionalNumber=(key:string)=>c.query.has(key)?Number(c.query.get(key)):undefined;
    const technical=parse(shopTechnicalFilter,{
      voltage:optionalNumber('voltage'),contactCount:optionalNumber('contactCount'),
      connection:c.query.get('connection')??undefined,side:c.query.get('side')??undefined,
    });
    return checkedShopRead(c,target=>shop.search(c.query.get('q')??'',c.query.get('category')??'',
      Number(c.query.get('page')??'0'),Number(c.query.get('limit')??'24'),technical,
      c.query.get('inStock')==='1',c.query.get('includeKits')==='1',target));
  });
  r.get('/api/shop/selection', true, async (c: AuthedCtx) => {
    const raw = c.query.get('ids') ?? '';
    const ids = raw.split(',').filter(Boolean).slice(0, 50);
    if (ids.some((id) => !z.string().uuid().safeParse(id).success)) throw bad('bad_ids', 'Неверный артикул товара');
    return checkedShopRead(c,target=>shop.selection(ids,target));
  });
  r.get('/api/shop/index/manifest', true, () => shop.indexManifest());
  r.get('/api/shop/index/page', true, (c: AuthedCtx) => {
    const after = c.query.get('after');
    if (after && !z.string().uuid().safeParse(after).success) throw bad('bad_cursor', 'Некорректный курсор');
    return shop.indexPage(after, Number(c.query.get('limit') ?? '750'));
  });
  r.get('/api/shop/index/changes', true, (c: AuthedCtx) => {
    const after = c.query.get('after') ?? '0';
    if (!/^\d{1,19}$/.test(after)) throw bad('bad_cursor', 'Неверная версия справочника');
    return shop.indexChanges(after, Number(c.query.get('limit') ?? '750'));
  });
  r.get('/api/shop/products/:id/analogs', true, (c: AuthedCtx) => shop.alternatives(c.params.id));
  r.post('/api/admin/shop/products/:id/analogs', ['admin'], (c: AuthedCtx) => {
    const b = parse(z.object({
      analogId: z.string().uuid(), source: z.string().min(3).max(300), verified: z.boolean().default(false),
    }), c.body);
    return shop.linkAnalog(c.user, c.params.id, b.analogId, b.source, b.verified);
  });
  registerShopTechnicalSpecsRoutes(r,d.db,settings);
  registerShopProductGalleryRoutes(r,d.db,settings);
  registerShopBuyerPhotoRoutes(r,d.db);
  // Reference-only catalog: no fictitious prices or stock, and no sales before opening.
  r.get('/api/shop/catalog/search', true, (c: AuthedCtx) => {
    if(c.query.has('reference')){
      const allowed=new Set(['q','category','page','reference']);
      if(c.query.getAll('reference').length!==1||c.query.get('reference')!=='diagnostic'||
         [...c.query.keys()].some(k=>!allowed.has(k)||c.query.getAll(k).length!==1))
        throw bad('bad_diagnostic_reference','Неверный запрос справочника диагностики');
      return partCatalog.diagnosticSearch(c.query.get('q')??'',c.query.get('category')??'all',c.query.get('page')??'0');
    }
    return partCatalog.search(c.query.get('q') ?? '', c.query.get('category') ?? '', Number(c.query.get('page') ?? '0'));
  });
  r.get('/api/shop/catalog/index/manifest', true, () => partCatalog.indexManifest());
  r.get('/api/shop/catalog/index/page', true, (c: AuthedCtx) => {
    const after = c.query.get('after');
    if (after && !z.string().uuid().safeParse(after).success)
      throw bad('bad_cursor', 'Некорректный курсор');
    return partCatalog.indexPage(after, Number(c.query.get('limit') ?? '750'));
  });
  r.get('/api/shop/catalog/index/changes', true, (c: AuthedCtx) =>
    partCatalog.indexChanges(c.query.get('after') ?? '0', Number(c.query.get('limit') ?? '750')));
  // Upload preview and import are deliberately admin-only, licensed-data gated,
  // and capped at 200 records per atomic request.
  const catalogRecordSchema = z.object({
    brand: z.string().min(1).max(80),
    article: z.string().min(2).max(100),
    name: z.string().min(2).max(120),
    category: z.string().min(1).max(30),
    searchTerms: z.string().max(400).nullable().optional(),
  });
  r.post('/api/admin/shop/catalog/import', ['admin'], (c: AuthedCtx) =>
    partCatalog.importBatch(c.user, parse(z.object({
      sourceNote: z.string().trim().min(3).max(300),
      rightsConfirmed: z.literal(true),
      dryRun: z.boolean().default(true),
      rows: z.array(catalogRecordSchema).min(1).max(200),
    }), c.body)));
  r.get('/api/admin/shop/catalog/stats', ['admin'], () => partCatalog.stats());
  r.get('/api/admin/shop/catalog', ['admin'], (c: AuthedCtx) =>
    partCatalog.adminList(c.query.get('q') ?? '', c.query.get('state') ?? 'all',
      Number(c.query.get('page') ?? '0')));
  r.post('/api/admin/shop/catalog/:id/review', ['admin'], (c: AuthedCtx) => {
    if (!z.string().uuid().safeParse(c.params.id).success) throw bad('bad_id', 'Неверный идентификатор');
    const b = parse(z.object({
      reviewed: z.boolean(),
      expectedUpdatedAt: z.string().datetime().optional(),
      expectedName: z.string().max(120).optional(),
      expectedSourceNote: z.string().max(300).optional(),
      expectedBrand: z.string().max(80).optional(),
      expectedArticle: z.string().max(100).optional(),
      expectedCategory: z.string().max(30).optional(),
      expectedSearchTerms: z.string().max(400).nullable().optional(),
    }), c.body);
    return partCatalog.review(c.user, c.params.id, b.reviewed, b);
  });
  r.get('/api/shop/history', true, (c: AuthedCtx) => {
    const vehicleId = c.query.get('vehicleId');
    if (vehicleId && !z.string().uuid().safeParse(vehicleId).success) throw bad('bad_vehicle', 'Неверная машина');
    const trailerId=c.query.get('trailerId');
    if(trailerId&&!z.string().uuid().safeParse(trailerId).success)throw bad('bad_trailer');
    return shop.history(c.user, vehicleId, Number(c.query.get('page') ?? '0'),trailerId);
  });
  r.get('/api/shop/products/:id/photo', false, async (c: Ctx) => { const f = await shop.photo(c.params.id); return new Raw(f.mime, f.body, { 'cache-control': 'public, max-age=86400' }); });
  r.post('/api/shop/orders', true, (c: AuthedCtx) => shop.order(c.user, parse(z.object({
    requireFitment:z.boolean().optional(),
    items: z.array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(1).max(99) })).min(1).max(50),
    delivery: z.enum(['pickup', 'delivery', 'master']), address: z.string().max(300).nullable().optional(), orderId: z.string().uuid().nullable().optional(),
    payment: z.enum(['on_receipt', 'invoice']).optional(), comment: z.string().max(500).nullable().optional(),
    vehicleId: z.string().uuid().nullable().optional(),garageTrailerId:z.string().uuid().nullable().optional(),
  }), c.body), typeof c.headers['idempotency-key'] === 'string' ? c.headers['idempotency-key'] : undefined));
  r.get('/api/shop/checkout-receipt', true, (c:AuthedCtx)=>shop.checkoutReceipt(c.user,
    typeof c.headers['idempotency-key']==='string'?c.headers['idempotency-key']:undefined));
  r.get('/api/shop/orders', true, (c: AuthedCtx) => shop.myOrders(c.user));
  r.get('/api/shop/orders/:id', true, (c: AuthedCtx) => shop.myOrder(c.user,parse(z.string().uuid(),c.params.id)));
  r.post('/api/shop/orders/:id/cancel', true, (c: AuthedCtx) => shop.cancelMine(c.user, c.params.id));
  // Courier: courier credentials never expose other buyers, order codes or
  // admin controls. A buyer separately confirms delivery after code verification.
  r.get('/api/admin/couriers', ['admin'], () => deliveries.candidates());
  r.post('/api/admin/shop/orders/:id/courier', ['admin'], (c:AuthedCtx) =>
    deliveries.assign(c.user,c.params.id,parse(z.object({courierId:z.string().uuid()}),c.body).courierId));
  r.post('/api/admin/shop/orders/:id/courier/reset-receipt', ['admin'], (c:AuthedCtx) =>
    deliveries.resetReceipt(c.user,c.params.id,parse(z.object({
      reason:z.string().trim().min(10).max(500)
    }).strict(),c.body).reason));
  r.get('/api/courier/presence', ['courier'], (c:AuthedCtx) => deliveries.presence(c.user));
  r.put('/api/courier/presence', ['courier'], async (c:AuthedCtx) => {
    const result=await deliveries.setPresence(c.user,parse(z.object({online:z.boolean()}),c.body).online);
    // Only after commit: other devices of this account reread authenticated presence.
    // No delivery IDs, addresses, availability values or push notification payload.
    notifier.live([c.user.id],{type:'courier_presence_changed'});
    return result;
  });
  r.get('/api/courier/jobs', ['courier'], (c:AuthedCtx) => deliveries.list(c.user));
  r.get('/api/courier/jobs/page', ['courier'], (c:AuthedCtx) => {
    const b=parse(z.object({view:z.enum(['active','history']).default('active'),
      page:z.coerce.number().int().min(1).max(1000000).default(1),
      q:z.string().regex(/^\d{0,10}$/).default('')}),
      {view:c.query.get('view')??undefined,page:c.query.get('page')??undefined,q:c.query.get('q')??undefined});
    return deliveries.page(c.user,b.view,b.page,b.q);
  });
  r.get('/api/courier/shop-order/:id', ['courier'], (c:AuthedCtx) => deliveries.resolveShopOrder(c.user,parse(z.string().uuid(),c.params.id)));
  r.get('/api/courier/jobs/:id', ['courier'], (c:AuthedCtx) => deliveries.one(c.user,c.params.id));
  r.post('/api/courier/jobs/:id/stage', ['courier'], (c:AuthedCtx) =>
    deliveries.progress(c.user,c.params.id,parse(z.object({
      status:z.enum(['picked_up','en_route','arrived'])
    }),c.body).status));
  r.post('/api/courier/jobs/:id/verify', ['courier'], (c:AuthedCtx) =>
    deliveries.verify(c.user,c.params.id,parse(z.object({
      code:z.string().regex(/^\d{6}$/)
    }),c.body).code));
  r.get('/api/shop/orders/:id/receipt-code', true, (c:AuthedCtx) =>
    deliveries.receiptCode(c.user,c.params.id));
  r.post('/api/shop/orders/:id/confirm-received', true, (c:AuthedCtx) =>
    deliveries.confirmReceived(c.user,c.params.id));
  // Autokontinent purchase identifiers: strictly admin-only; there is no supplier API connection yet.
  r.get('/api/admin/shop/supplier/status', ['admin'], () => shop.supplierStatus());
  r.get('/api/admin/shop/products/:id/supplier', ['admin'], (c: AuthedCtx) => shop.supplierRef(c.params.id));
  r.put('/api/admin/shop/products/:id/supplier', ['admin'], (c: AuthedCtx) => {
    const body = parse(z.object({
      article: z.string().trim().min(2).max(100),
      brand: z.string().trim().max(80).nullable().optional(),
      sourceNote: z.string().trim().max(500).nullable().optional(),
      verified: z.boolean().default(false),
    }), c.body);
    return shop.setSupplierRef(c.user, c.params.id, body);
  });
  r.delete('/api/admin/shop/products/:id/supplier', ['admin'], (c: AuthedCtx) =>
    shop.clearSupplierRef(c.user, c.params.id));
  r.get('/api/admin/shop/products', ['admin'], () => shop.adminProducts());
  r.post('/api/admin/shop/products', ['admin'], (c: AuthedCtx) => shop.saveProduct(c.user, null, parse(productSchema, c.body)));
  r.put('/api/admin/shop/products/:id', ['admin'], (c: AuthedCtx) => shop.saveProduct(c.user, c.params.id, parse(productSchema, c.body)));
  r.delete('/api/admin/shop/products/:id', ['admin'], (c: AuthedCtx) => shop.deleteProduct(c.user, c.params.id));
  r.get('/api/admin/shop/orders', ['admin'], (c: AuthedCtx) => shop.adminOrders(c.query.get('status') ?? undefined));
  r.post('/api/admin/shop/orders/:id/status', ['admin'], (c: AuthedCtx) => {
    const b = parse(z.object({ status: z.enum(['confirmed', 'ready', 'shipped', 'done', 'cancelled']), note: z.string().max(300).optional() }), c.body);
    return shop.setStatus(c.user, c.params.id, b.status, b.note);
  });

  // Модерация -----------------------------------------------------------------
  r.post('/api/appeals', true, (c: AuthedCtx) => moderation.appeal(c.user, parse(z.object({ text: z.string().max(2000) }), c.body).text));
  r.post('/api/appeals/blocked', false, async (c: Ctx) => {
    const b = parse(z.object({ phone: z.string(), appealToken: z.string().max(100), text: z.string().max(2000) }), c.body);
    const phone = normalizePhone(b.phone);
    if (!phone || !checkAppealToken(phone, b.appealToken, now())) throw new HttpError(403, 'bad_token', 'Войдите по коду ещё раз — и сразу отправьте обжалование');
    const u = await d.db.one<{ id: string }>(`select id from users where phone=$1 and status='blocked'`, [phone]);
    if (!u) throw new HttpError(404, 'not_found', 'Аккаунт не заблокирован');
    return moderation.appealBlocked(u.id, b.text);
  });
  r.post('/api/reviews/:id/contest', true, (c: AuthedCtx) => moderation.contestReview(c.user, c.params.id, parse(z.object({ text: z.string().min(5).max(1000) }), c.body).text));
  r.get('/api/me/reviews', true, (c: AuthedCtx) => reviews.about(c.user.id));
  r.get('/api/my-cases', true, (c: AuthedCtx) => moderation.mine(c.user));
  r.get('/api/mod/cases', staff, (c: AuthedCtx) => moderation.queue(c.query.get('status') === 'resolved' ? 'resolved' : 'open', c.query.get('kind') ?? undefined));
  r.get('/api/mod/cases/:id', staff, (c: AuthedCtx) => moderation.caseView(c.params.id));
  r.post('/api/mod/cases/:id/decide', staff, (c: AuthedCtx) => {
    const b = parse(z.object({ decision: z.string().max(20), note: z.string().max(1000).optional() }), c.body);
    return moderation.decide(c.user, c.params.id, b.decision, b.note);
  });
  r.post('/api/mod/cases/:id/reopen', staff, (c: AuthedCtx) => moderation.reopen(c.user, c.params.id));
  r.post('/api/mod/cases/:id/priority', staff, (c: AuthedCtx) => moderation.setPriority(c.user, c.params.id, parse(z.object({ priority: z.number().int().min(1).max(3) }), c.body).priority));
  r.post('/api/mod/cases/:id/enter-chat', staff, (c: AuthedCtx) => moderation.enterChat(c.user, c.params.id));

  // Персональные данные ---------------------------------------------------------
  r.get('/api/me/privacy', true, (c: AuthedCtx) => privacy.status(c.user));
  r.get('/api/me/export', true, (c: AuthedCtx) => privacy.export(c.user));
  r.post('/api/me/delete', true, (c: AuthedCtx) => privacy.requestDelete(c.user));
  r.delete('/api/me/delete', true, (c: AuthedCtx) => privacy.cancelDelete(c.user));

  // Мой парк --------------------------------------------------------------------
  // Страхование и ТО (восстановлено из согласованной рабочей ветки) ----------
  const vehicleRequestKind = z.enum(['insurance', 'inspection']);
  const vehicleRequestStatus = z.enum(['in_review', 'need_documents', 'sent_to_partner', 'completed', 'rejected', 'cancelled']);
  r.get('/api/vehicles/:id/service-history', true, (c: AuthedCtx) => vehicleRequests.history(c.user, c.params.id));
  r.patch('/api/vehicle-service-requests/:id/renewal', true, async (c: AuthedCtx) => {
    const b = parse(z.object({ expiresOn: z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/) }), c.body);
    const updated = await vehicleRequests.renewPolicy(c.user, c.params.id, b.expiresOn);
    notifier.live(await vehicleRequests.recipients(updated), { type: 'vehicle_service', vehicleId: updated?.vehicle_id, requestId: updated?.id });
    return updated;
  });
  r.get('/api/vehicle-service-requests', true, (c: AuthedCtx) => vehicleRequests.mine(c.user));
  r.get('/api/insurance/agents', true, () => insuranceFlow.agents());
  const truckInsuranceFields = z.object({
    brand: z.string().trim().min(1).max(90), model: z.string().trim().min(1).max(90),
    year: z.string().regex(/^\d{4}$/), vin: z.string().trim().min(11).max(17),
    plate: z.string().trim().min(3).max(24), category: z.string().trim().max(60),
    bodyType: z.string().trim().max(90), enginePower: z.string().trim().max(60),
    maximumMass: z.string().trim().max(40), emptyMass: z.string().trim().max(40),
    chassisNumber: z.string().trim().max(50), registrationCertificate: z.string().trim().max(80),
    engineNumber: z.string().trim().max(80), trailerPlate: z.string().trim().max(30),
    registrationRegion: z.string().trim().max(90), usage: z.string().trim().max(120),
  }).strict();
  r.post('/api/vehicle-service-requests', true, async (c: AuthedCtx) => {
    const b = parse(z.object({
      vehicleId: z.string().uuid().optional(), kind: vehicleRequestKind, comment: z.string().max(2000).optional(),
      insurance: z.object({
        agentId:z.string().uuid(),
        consentToPartner:z.literal(true),
        details:z.object({
          applicant:z.object({firstName:z.string().trim().min(1).max(90),
            lastName:z.string().trim().min(1).max(90), middleName:z.string().trim().max(90).optional()}),
          vehicle:truckInsuranceFields,
        }),
      }).optional(),
    }), c.body);
    const created = await vehicleRequests.create(c.user,b.vehicleId,b.kind,b.comment,b.insurance ? {...b.insurance,details:{...b.insurance.details,consentAt:new Date().toISOString()}} : undefined);
    const recipients = await vehicleRequests.recipients(created!);
    if(b.insurance) recipients.push(b.insurance.agentId);
    notifier.live(recipients,{type:'vehicle_service',vehicleId:created?.vehicle_id,requestId:created?.id});
    return created;
  });
  // Quotation and PDF workflow: real insured customer vs designated agent, never automatic insurer API calls.
  r.get('/api/insurance/requests/:id', true, (c:AuthedCtx)=>insuranceFlow.detail(c.user,c.params.id));
  r.post('/api/insurance/requests/:id/accept', ['insurer'], async (c:AuthedCtx)=>{
    await offers.requireInsurer(c.user);
    const out=await insuranceFlow.accept(c.user,c.params.id);
    const item=await insuranceFlow.detail(c.user,c.params.id);
    notifier.live([item.request.owner_id],{type:'vehicle_service',requestId:c.params.id});
    return out;
  });
  r.post('/api/insurance/requests/:id/offers', ['insurer'], async (c:AuthedCtx)=>{
    await offers.requireInsurer(c.user);
    const o=z.object({company:z.string().trim().min(1).max(140),
      product:z.string().trim().min(1).max(140),
      premiumKopecks:z.number().int().positive().max(1_000_000_000),
      description:z.string().max(1000),coverage:z.string().max(800)});
    const b=parse(z.object({offers:z.array(o).min(1).max(20)}),c.body);
    const out=await insuranceFlow.publish(c.user,c.params.id,b.offers);
    const item=await insuranceFlow.detail(c.user,c.params.id);
    await notifier.notify([item.request.owner_id],
      {type:'vehicle_service',requestId:c.params.id},
      {kind:'normal',title:'Пришли страховые предложения',
       body:'Сравните цены и выберите вариант в страховой заявке.',
       data:{requestId:c.params.id}}).catch(()=>{});
    return out;
  });
  r.post('/api/insurance/requests/:id/choose',true,async(c:AuthedCtx)=>{
    const b=parse(z.object({proposalId:z.string().uuid()}),c.body);
    const out=await insuranceFlow.choose(c.user,c.params.id,b.proposalId);
    const item=await insuranceFlow.detail(c.user,c.params.id);
    notifier.live([item.request.owner_id,item.request.assigned_to].filter(Boolean),
      {type:'vehicle_service',requestId:c.params.id});
    return out;
  });
  r.post('/api/insurance/requests/:id/messages',true,async(c:AuthedCtx)=>{
    const b=parse(z.object({message:z.string().trim().min(1).max(2000),requestKey:z.string().uuid().optional()}),c.body);
    const out=await insuranceFlow.message(c.user,c.params.id,b.message,b.requestKey);
    const item=await insuranceFlow.detail(c.user,c.params.id);
    notifier.live([item.request.owner_id,item.request.assigned_to].filter(Boolean),
      {type:'vehicle_service',requestId:c.params.id});
    return out;
  });
  r.post('/api/insurance/requests/:id/policy', ['insurer'],async(c:AuthedCtx)=>{
    await offers.requireInsurer(c.user);
    const b=parse(z.object({dataUrl:z.string().max(6_100_000),
      fileName:z.string().max(120),expiresOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)}),c.body);
    const out=await insuranceFlow.uploadPolicy(c.user,c.params.id,b.dataUrl,b.fileName,b.expiresOn);
    const item=await insuranceFlow.detail(c.user,c.params.id);
    await notifier.notify([item.request.owner_id],{type:'vehicle_service',requestId:c.params.id},
      {kind:'normal',title:'Готовый страховой полис',body:'PDF-полис загружен в переписку по вашей заявке.',
        data:{requestId:c.params.id}}).catch(()=>{});
    return out;
  });
  r.get('/api/insurance/requests/:id/policy',true,async(c:AuthedCtx)=>{
    const file=await insuranceFlow.downloadPolicy(c.user,c.params.id);
    return new Raw('application/pdf',file.body,{
      'content-disposition':'attachment; filename="insurance-policy.pdf"'
    });
  });
  r.post('/api/vehicle-service-requests/:id/cancel', true, async (c: AuthedCtx) => {
    const updated = await vehicleRequests.cancel(c.user, c.params.id);
    notifier.live(await vehicleRequests.recipients(updated), { type: 'vehicle_service', vehicleId: updated?.vehicle_id, requestId: updated?.id });
    return updated;
  });
  r.get('/api/admin/insurers', ['admin'], (c: AuthedCtx) => vehicleRequests.insurers(c.user));
  r.post('/api/admin/vehicle-service-requests/:id/assign-insurer', staff, async (c: AuthedCtx) => {
    const b = parse(z.object({ insurerId: z.string().uuid() }), c.body);
    const request = await vehicleRequests.assignInsurer(c.user, c.params.id, b.insurerId);
    notifier.live([b.insurerId], { type: 'vehicle_service', requestId: request.id, vehicleId: request.vehicle_id });
    return request;
  });
  r.get('/api/insurer/requests', ['insurer'], (c: AuthedCtx) => vehicleRequests.insurerQueue(c.user));
  r.get('/api/insurer/requests/page', ['insurer'], (c: AuthedCtx) => {
    const b=parse(z.object({view:z.enum(['active','history','all']).default('active'),group:z.enum(['action','working']).optional(),
      page:z.coerce.number().int().min(1).max(1000000).default(1),q:z.string().max(100).default('')}),
      {view:c.query.get('view')??undefined,group:c.query.get('group')??undefined,page:c.query.get('page')??undefined,q:c.query.get('q')??undefined});
    return vehicleRequests.insurerPage(c.user,b.view,b.page,b.q,b.group??null);
  });
  r.get('/api/admin/inspection-partners', ['admin','moderator'], (c: AuthedCtx) => vehicleRequests.inspectionPartners(c.user));
  r.get('/api/insurer/inspections', ['insurer','inspection_operator'], (c: AuthedCtx) => vehicleRequests.inspectionQueue(c.user));
  r.get('/api/insurer/inspections/page', ['insurer','inspection_operator'], (c: AuthedCtx) => {
    const b=parse(z.object({view:z.enum(['active','history','all']).default('active'),
      page:z.coerce.number().int().min(1).max(1000000).default(1),q:z.string().max(100).default('')}),
      {view:c.query.get('view')??undefined,page:c.query.get('page')??undefined,q:c.query.get('q')??undefined});
    return vehicleRequests.inspectionPage(c.user,b.view,b.page,b.q);
  });
  r.get('/api/insurer/inspections/:id', ['insurer','inspection_operator'], (c: AuthedCtx) =>
    vehicleRequests.inspectionDetail(c.user,parse(z.string().uuid(),c.params.id)));
  r.get('/api/insurer/finance', ['insurer','inspection_operator'], (c: AuthedCtx) => partnerFinance.mine(c.user));
  r.post('/api/admin/partner-finance/accruals', ['admin'], (c: AuthedCtx) => {
    const b=parse(z.object({requestId:z.string().uuid(),amountKopecks:z.number().int().positive().safe(),note:z.string().trim().min(3).max(1000)}),c.body);
    return partnerFinance.recordAccrual(c.user,b.requestId,b.amountKopecks,b.note);
  });

  r.post('/api/admin/partner-finance/reversals', ['admin'], (c: AuthedCtx) => {
    const b=parse(z.object({
      requestId:z.string().uuid(),amountKopecks:z.number().int().positive().safe(),
      reason:z.string().trim().min(3).max(1000)
    }),c.body);
    return partnerFinance.recordReversal(c.user,b.requestId,b.amountKopecks,b.reason);
  });

  r.post('/api/admin/partner-finance/payouts', ['admin'], (c: AuthedCtx) => {
    const b=parse(z.object({
      requestId:z.string().uuid(),amountKopecks:z.number().int().positive().safe(),
      reference:z.string().trim().min(3).max(1000)
    }),c.body);
    return partnerFinance.recordPayout(c.user,b.requestId,b.amountKopecks,b.reference);
  });

  r.patch('/api/insurer/inspections/:id', ['insurer','inspection_operator'], async (c: AuthedCtx) => {
    await (c.user.roles.includes('inspection_operator') ? offers.requireInspection(c.user) : offers.requireInsurer(c.user));
    const b = parse(z.object({status:z.enum(['completed','rejected']),note:z.string().max(2000).optional()}),c.body);
    const updated = await vehicleRequests.updateInspection(c.user,c.params.id,b.status,b.note);
    await notifier.notify(await vehicleRequests.recipients(updated),
      {type:'vehicle_service',requestId:updated.id,vehicleId:updated.vehicle_id,status:updated.status},
      {kind:'normal',title:b.status==='completed'?'Заявка на техосмотр завершена в TrakSOS':'Заявка на техосмотр отклонена',
       body:b.status==='completed'?'Результат партнёра доступен в истории автомобиля. Это не подтверждение выдачи диагностической карты.':'Причина указана в истории автомобиля.',
       data:{vehicleId:String(updated.vehicle_id),requestId:String(updated.id),status:b.status}}).catch(error=>console.warn('[inspection notification]',error));
    return updated;
  });

  r.post('/api/admin/vehicle-service-requests/:id/assign-inspection', staff, async (c: AuthedCtx) => {
    const b = parse(z.object({ partnerId: z.string().uuid() }), c.body);
    const request = await vehicleRequests.assignInspection(c.user,c.params.id,b.partnerId);
    notifier.live([b.partnerId],{type:'vehicle_service',requestId:request.id,vehicleId:request.vehicle_id});
    return request;
  });

  r.patch('/api/insurer/requests/:id', ['insurer'], async (c: AuthedCtx) => {
    const b = parse(z.object({ status: z.enum(['completed', 'rejected']), note: z.string().max(2000).optional(),
      policyExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }), c.body);
    const updated = await vehicleRequests.setStatus(c.user, c.params.id, b.status, b.note, b.policyExpiresOn);
    const recipients = await vehicleRequests.recipients(updated);
    await notifier.notify(recipients, { type: 'vehicle_service', requestId: updated.id, vehicleId: updated.vehicle_id, status: updated.status },
      { kind: 'normal', title: b.status === 'completed' ? 'Страхование оформлено' : 'Страхование отклонено',
        body: updated.staff_note || (b.status === 'completed' ? 'Проверьте срок полиса в гараже' : 'Посмотрите комментарий в истории машины'),
        data: { vehicleId: String(updated.vehicle_id), requestId: String(updated.id) } });
    return updated;
  });
  r.get('/api/admin/vehicle-service-requests', ['admin'], (c: AuthedCtx) => vehicleRequests.queue(c.user));
  r.get('/api/admin/vehicle-service-requests/page', ['admin'], (c: AuthedCtx) => {
    const b=parse(z.object({kind:z.enum(['insurance','inspection']).optional(),view:z.enum(['active','history','all']).default('active'),
      page:z.coerce.number().int().min(1).max(1000000).default(1),q:z.string().max(100).default(''),
      assignment:z.enum(['all','assigned','unassigned']).default('all'),partner:z.string().uuid().optional(),needsAction:z.enum(['yes','no']).default('no')}),
      {kind:c.query.get('kind')??undefined,view:c.query.get('view')??undefined,
        page:c.query.get('page')??undefined,q:c.query.get('q')??undefined,assignment:c.query.get('assignment')??undefined,
        partner:c.query.get('partner')??undefined,needsAction:c.query.get('needsAction')??undefined});
    return vehicleRequests.adminPage(c.user,b.kind??null,b.view,b.page,b.q,b.assignment,b.partner??null,b.needsAction==='yes');
  });
  r.patch('/api/admin/vehicle-service-requests/:id', staff, async (c: AuthedCtx) => {
    const b = parse(z.object({ status: vehicleRequestStatus, note: z.string().max(2000).optional(), policyExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }), c.body);
    const updated = await vehicleRequests.setStatus(c.user, c.params.id, b.status, b.note, b.policyExpiresOn);
    const recipients = await vehicleRequests.recipients(updated);
    const event = { type: 'vehicle_service', vehicleId: updated?.vehicle_id, requestId: updated?.id, status: updated?.status };
    const important: Record<string, { title: string; body: string }> = {
      need_documents: { title: 'Нужны документы по заявке', body: updated?.staff_note || 'Откройте историю автомобиля и проверьте комментарий специалиста.' },
      completed: { title: 'Услуга выполнена', body: updated?.kind === 'insurance' ? 'Страхование завершено. Проверьте срок полиса в гараже.' : 'Техосмотр завершён. Подробности доступны в гараже.' },
      rejected: { title: 'Заявка отклонена', body: updated?.staff_note || 'Причину можно посмотреть в истории автомобиля.' },
    };
    if (important[b.status]) {
      await notifier.notify(recipients, event, {
        kind: 'normal', ...important[b.status],
        data: { vehicleId: String(updated.vehicle_id), requestId: String(updated.id), status: b.status },
      }).catch((error) => console.warn('[vehicle service notification]', error));
    } else {
      notifier.live(recipients, event);
    }
    return updated;
  });
  r.get('/api/insurance-reminders/settings', true, async (c: AuthedCtx) => {
    const ownerId = c.user.owner_id ?? c.user.id;
    const row = await d.db.one<{ insurance_reminders_enabled: boolean }>(
      'select insurance_reminders_enabled from users where id=$1', [ownerId]);
    return { enabled: row?.insurance_reminders_enabled ?? true };
  });
  r.put('/api/insurance-reminders/settings', true, async (c: AuthedCtx) => {
    if (c.user.owner_id) throw forbidden('Настройками напоминаний управляет владелец');
    const { enabled } = parse(z.object({ enabled: z.boolean() }), c.body);
    await d.db.query('update users set insurance_reminders_enabled=$2 where id=$1', [c.user.id, enabled]);
    return { enabled };
  });
  r.get('/api/client/calendar', ['client', 'driver'], (c: AuthedCtx) =>
    clientCalendar(d.db, c.user, c.query.get('from'), c.query.get('to')));
  r.get('/api/performer/calendar', ['master','tow'], (c: AuthedCtx) =>
    performerCalendar(d.db, c.user, c.query.get('from'), c.query.get('to')));
  r.get('/api/fleet', true, (c: AuthedCtx) => fleet.get(c.user));
  r.put('/api/fleet', true, (c: AuthedCtx) => fleet.set(c.user, parse(z.object({
    mode: z.enum(['limit', 'approve']).optional(),
    perOrder: z.number().int().min(0).max(100_000_000).nullable().optional(), perMonth: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    allow: z.object({ repair: z.boolean().optional(), tow: z.boolean().optional(), consult: z.boolean().optional(), service: z.boolean().optional(), shop: z.boolean().optional(), insurance: z.boolean().optional(), inspection: z.boolean().optional() }).optional(),
    edoPdfOnly: z.boolean().optional(),
  }), c.body)));
  r.post('/api/fleet/vehicles/:id/new-qr', true, (c: AuthedCtx) => fleet.newQr(c.user, c.params.id));
  r.get('/api/fleet/rules', true, (c: AuthedCtx) => fleet.rules(c.user));
  r.post('/api/orders/:id/owner-decision', true, (c: AuthedCtx) => {
    const b = parse(z.object({ approve: z.boolean(), reason: z.string().max(300).optional() }), c.body);
    return orders.ownerDecision(c.user, c.params.id, b.approve, b.reason);
  });
  r.get('/api/qr/:code', false, (c: Ctx) => fleet.qrInfo(c.params.code));
  r.post('/api/qr/:code/join', true, (c: AuthedCtx) => fleet.qrJoin(c.user, c.params.code));

  // Рембаза: кабинет сервиса ---------------------------------------------------
  const centerSchema = z.object({
    name: z.string().min(2).max(120).optional(), address: z.string().min(3).max(300).optional(),
    lat: z.number().min(-90).max(90).nullable().optional(), lng: z.number().min(-180).max(180).nullable().optional(),
    hours: z.string().max(60).optional(), inn: z.string().max(12).nullable().optional(),
    brands: z.array(z.string().max(40)).max(40).optional(),
    staff: z.record(z.string().max(20), z.enum(['own', 'invite', 'none'])).optional(),
    conditions: z.array(z.enum(['parking', 'pit', 'lift', 'night'])).max(4).optional(),
    accepts: z.array(z.enum(['quick', 'day', 'long'])).max(3).optional(),
    closedDays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60).optional(),
    paused: z.boolean().optional(),
  });
  r.get('/api/base/availability', ['service'], (c: AuthedCtx) => centers.availability(c.user));
  r.put('/api/base/availability', ['service'], (c: AuthedCtx) =>
    centers.availability(c.user, parse(z.object({paused:z.boolean()}).strict(), c.body).paused));
  r.get('/api/base', true, (c: AuthedCtx) => centers.cabinet(c.user));
  r.put('/api/base', true, (c: AuthedCtx) => centers.save(c.user, parse(centerSchema, c.body)));
  r.post('/api/base/confirm-accepts', ['service'], (c: AuthedCtx) => centers.confirmAccepts(c.user,parse(z.object({expected:z.array(z.string().max(40)).max(20).optional()}).strict(),c.body??{}).expected));
  r.post('/api/base/bookings/:id/respond', ['service'], (c: AuthedCtx) => centers.respond(c.user, c.params.id, parse(z.object({
    action: z.enum(['accept', 'clarify', 'decline', 'undo']), time: z.string().max(20).optional(), q: z.string().max(300).optional(), reason: z.string().max(200).optional(),
  }), c.body)));
  r.post('/api/base/bookings/:id/status', ['service'], (c: AuthedCtx) => centers.setStatus(c.user, c.params.id, parse(z.object({ status: z.string().max(20) }), c.body).status));
  r.post('/api/base/bookings/:id/note', ['service'], (c: AuthedCtx) => centers.note(c.user, c.params.id, parse(z.object({ text: z.string().max(500).optional(), notesPublic: z.boolean().optional() }), c.body)));
  r.post('/api/base/bookings/:id/still-here', ['service'], (c: AuthedCtx) => centers.stillHere(c.user, c.params.id));
  r.post('/api/base/bookings/:id/ready', ['service'], (c: AuthedCtx) => centers.ready(c.user, c.params.id, parse(z.object({ works: z.array(z.string().max(80)).max(20) }), c.body).works));
  r.post('/api/base/bookings/:id/invoice', ['service'], (c: AuthedCtx) => { const b = parse(z.object({ amount: z.number().int().min(100).max(100_000_000), partsAmount: z.number().int().min(0).max(100_000_000).optional(), points: money.optional(), expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional() }).strict(), c.body); return centers.invoice(c.user, c.params.id, b.amount, b.points ?? 0, b.partsAmount ?? 0, b.expectedRevision); });
  // Сколько баллов рембаза может погасить в счёте на сумму amount
  r.get('/api/base/points', ['service'], async (c: AuthedCtx) => { const fees = await settings.get('fees'); const amount = Number(c.query.get('amount') ?? 0) || 0; const commission = Math.min(Math.round(amount * Math.min(5,fees.serviceCommissionPct) / 100), fees.serviceCommissionMax ?? 500_000,500_000); return referral.available(c.user.id, commission); });
  r.get('/api/base/bookings/:id/company', ['service'], (c: AuthedCtx) => centers.companyCard(c.user, c.params.id));
  // Рембаза: клиент
  r.get('/api/services', true, (c: AuthedCtx) => {
    const q = c.query;
    const num = (x: string | null) => (x == null || x === '' || !Number.isFinite(Number(x)) ? undefined : Number(x));
    return centers.list(c.user, { lat: num(q.get('lat')), lng: num(q.get('lng')), need: q.get('need') ?? undefined, brand: q.get('brand') ?? undefined });
  });
  r.get('/api/services/:id', true, (c: AuthedCtx) => centers.center(c.user, c.params.id));
  r.get('/api/services/:id/book-receipt', true, (c: AuthedCtx) => {
    const key=parse(z.string().uuid(),c.headers['idempotency-key']);
    return centers.bookingReceipt(c.user,c.params.id,key);
  });
  const stoBookingInput=z.object({
    vehicleId:z.string().uuid().nullable().optional(),garageTrailerId:z.string().uuid().nullable().optional(),
    need:z.string().max(20),day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time:z.string().max(20).nullable().optional(),arrival:z.enum(['self','tow']).default('self'),
    comment:z.string().max(500).nullable().optional(),fromOrderId:z.string().uuid().nullable().optional(),
    caseOrderId:z.string().uuid().nullable().optional(),recommendationId:z.string().uuid().nullable().optional(),
  });
  r.post('/api/services/:id/book', true, (c: AuthedCtx) => {
    if(c.headers['idempotency-key']!==undefined)
      throw bad('booking_attempt_route','Для защищённой отправки обновите форму записи');
    return centers.book(c.user,c.params.id,parse(stoBookingInput,c.body));
  });
  r.post('/api/services/:id/book-attempt', true, (c: AuthedCtx) => {
    const key=parse(z.string().uuid(),c.headers['idempotency-key']);
    return centers.book(c.user,c.params.id,parse(stoBookingInput,c.body),key);
  });
  r.get('/api/bookings', true, (c: AuthedCtx) => centers.myBookings(c.user));
  r.get('/api/bookings/:id', true, async (c: AuthedCtx) => {
    const booking=await centers.booking(c.user,c.params.id);
    if(!stoNightAgreement)return booking;
    const token=bearer(c.req);
    if(!token)return booking;
    const scope=await stoNightAgreement.read(sha256(token),c.params.id).catch(()=>null);
    if(!scope||scope.party!==(booking.mine?'station':'customer'))return booking;
    return {...booking,stoNightAgreementEnabled:true};
  });
  r.post('/api/bookings/:id/answer', true, (c: AuthedCtx) => {
    const input = parse(z.object({ text: z.string().min(2).max(500), expectedQuestion: z.string().min(1).max(300).optional() }), c.body);
    return centers.answer(c.user, c.params.id, input.text, input.expectedQuestion);
  });
  r.post('/api/bookings/:id/cancel', true, (c: AuthedCtx) => centers.cancel(c.user, c.params.id));
  r.post('/api/bookings/:id/confirm', true, (c: AuthedCtx) => centers.confirm(c.user, c.params.id, parse(z.object({
    agree: z.boolean(), stars: z.number().int().min(1).max(5).optional(), text: z.string().max(1000).optional(), why: z.string().max(1000).optional(),
  }), c.body)));
  r.post('/api/orders/:id/recommend-service', performerRoles, (c: AuthedCtx) => onsite.recommend(c.user, c.params.id, parse(z.object({ centerId: z.string().uuid().nullable() }), c.body).centerId));
  r.get('/api/admin/services', staff, () => centers.pending());
  r.get('/api/admin/service-payouts', ['admin'], () => centers.payoutsDue());
  // This is manual bank/receipt evidence, not a gateway transaction.
  r.get('/api/admin/service-finance', ['admin'], (c: AuthedCtx) => centers.financialRegister(c.user));
  r.get('/api/admin/bookings/:id/payment-events', ['admin'], (c: AuthedCtx) =>
    centers.paymentEvents(c.user,c.params.id));
  r.post('/api/admin/bookings/:id/payment-events', ['admin'], (c: AuthedCtx) =>
    centers.recordTransfer(c.user,c.params.id,parse(z.object({
      kind:z.enum(['receipt','refund']),
      amount:money.positive(),
      method:z.enum(['invoice','online','cash','other']),
      reference:z.string().trim().min(4).max(200),
    }).strict(),c.body)));
  r.post('/api/admin/bookings/:id/paid', ['admin'], (c: AuthedCtx) =>
    centers.markPaidOut(c.user, c.params.id, parse(z.object({
      reference:z.string().trim().min(4).max(200).optional(),
    }).strict(),c.body).reference));
  r.get('/api/base/money', ['service'], (c: AuthedCtx) => {
    const before=c.query.get('before');
    if(before!==null && !z.string().uuid().safeParse(before).success)
      throw bad('invalid_cursor','Некорректная страница счетов');
    return centers.money(c.user,before);
  });
  r.get('/api/admin/summary', ['admin'], () => stats.summary());
  r.get('/api/admin/live', ['admin'], () => stats.liveOrders());
  r.get('/api/admin/live/search', ['admin'], (c: AuthedCtx) => stats.liveOrders(parse(z.object({
    view:z.enum(['all','alerts','sos','searching','owner']),
    q:z.string().trim().max(160),
  }), {view:c.query.get('view')??'all',q:c.query.get('q')??''})));
  r.post('/api/admin/services/:id/verify', staff, (c: AuthedCtx) => centers.verify(c.user, c.params.id, parse(z.object({ decision: z.enum(['approved', 'rejected']) }), c.body).decision));
  // Explicit moderator attestation with a distinct documentary / visit record.
  // The routine business "verify" button must NEVER publish self-reported GPS.
  r.post('/api/admin/services/:id/verify-location', staff, (c: AuthedCtx) =>
    centers.verifyPublicLocation(c.user,c.params.id,parse(z.object({
      kind:z.enum(['official_registry','site_visit','verified_document']),
      reference:z.string().trim().min(8).max(500),
      confirmed:z.literal(true),
    }).strict(),c.body)));

  r.get('/api/my-performers', true, (c: AuthedCtx) => orders.myPerformers(c.user));
  r.put('/api/my-performers/:id', true, (c: AuthedCtx) => orders.setPref(c.user, c.params.id, parse(z.object({ pref: z.enum(['fav', 'hide']).nullable() }), c.body).pref));
  r.get('/api/performer/orders/page', performerRoles, (c: AuthedCtx) => {
    const view = c.query.get('view') ?? 'active';
    const page = c.query.get('page') ?? '1';
    const q = c.query.get('q') ?? '';
    if ((view !== 'active' && view !== 'history') || !/^[1-9][0-9]{0,5}$/.test(page) ||
        (q !== '' && !/^[0-9]{1,10}$/.test(q)) ||
        ['view','page','q'].some(k=>c.query.getAll(k).length>1) ||
        [...c.query.keys()].some(k=>!['view','page','q'].includes(k)))
      throw bad('bad_order_page', 'Некорректные параметры списка заявок');
    return orders.performerOrderPage(c.user,view,Number(page),q===''?null:Number(q));
  });
  r.get('/api/orders', true, (c: AuthedCtx) =>
    orders.list(c.user, c.query.get('as') === 'performer' ? 'performer' : 'client', c.query.get('status') ?? undefined));
  const orderPartsRecommendations = d.orderPartsRecommendationsEnabled === true && d.db.driver === 'pg'
    ? new OrderPartsRecommendations(d.db) : null;
  if (orderPartsRecommendations) registerOrderPartsRecommendationRoutes(r, orderPartsRecommendations);
  r.get('/api/orders/:id', true, async (c: AuthedCtx) => {
    const view=await orders.view(c.user,c.params.id);
    const partsRole = view.you === 'client' ? 'payer' : view.you === 'performer' ? 'master' : null;
    const partsRecommendationsAvailable = orderPartsRecommendations !== null && partsRole !== null && await orderPartsRecommendations.available(c.user,c.params.id,partsRole);
    const partsRecommendationsArchiveAvailable = orderPartsRecommendations !== null && partsRole !== null &&
      view.status === 'completed' && await orderPartsRecommendations.archiveAvailable(c.user,c.params.id);
    // Route availability only, not authorization. Each operation still checks live scope.
    return {...view,
      ...(orderPartsRecommendations ? {partsRecommendationsAvailable,partsRecommendationsArchiveAvailable} : {}),
      roadConnectivityAvailable:roadConnectivityRegistered&&view.you==='client',
      roadConnectivitySharingAvailable:roadConnectivitySharingRegistered&&(view.you==='client'||view.you==='performer')};
  });
  // Order photographs are genuine repair evidence: encryption at rest,
  // actor-scoped reads, and writes only by the assigned active performer.
  r.get('/api/orders/:id/photos', true, (c: AuthedCtx) =>
    orderPhotos.list(c.user,c.params.id));
  r.post('/api/orders/:id/photos', performerRoles, (c: AuthedCtx) =>
    orderPhotos.upload(c.user,c.params.id,parse(z.object({
      dataUrl:z.string().min(100).max(2_100_000)
    }).strict(),c.body).dataUrl));
  r.get('/api/orders/:id/photos/:photoId/file', true, async (c: AuthedCtx) => {
    const file=await orderPhotos.file(c.user,c.params.id,c.params.photoId);
    return new Raw(file.mime,file.body);
  });
  r.post('/api/orders/:id/accept', performerRoles, async (c: AuthedCtx) => (await offers.requirePerformer(c.user), orders.accept(c.user, c.params.id)));
  r.post('/api/orders/:id/decline', performerRoles, (c: AuthedCtx) => orders.decline(c.user, c.params.id));
  r.post('/api/orders/:id/drop', performerRoles, (c: AuthedCtx) => orders.drop(c.user, c.params.id, parse(z.object({ reason: z.string().min(2).max(300) }), c.body).reason));
  r.post('/api/orders/:id/step', performerRoles, (c: AuthedCtx) =>
    orders.performerStep(c.user, c.params.id, parse(z.object({ action: z.enum(['depart', 'arrive', 'start_work']) }), c.body).action));
  r.post('/api/orders/:id/amount', performerRoles, (c: AuthedCtx) => orders.proposeAmount(c.user, c.params.id, parse(z.object({
    // Суммы за работу здесь нет — её считает таймер. Только расходники и запчасти, каждая строкой
    extras: z.array(z.object({ name: z.string().min(2).max(60), amount: money })).max(10).optional(),
    result: z.enum(['solved', 'cause_found', 'not_found']).optional(), note: z.string().max(300).optional(),
  }), c.body)));
  // Work-complete without the customer: operational release, NOT payment confirmation.
  r.post('/api/orders/:id/emergency-close', performerRoles, (c: AuthedCtx) => {
    const b=parse(z.object({
      requestKey:z.string().min(8).max(100),
      reason:z.enum(['client_offline','client_unreachable','client_absent','other']),
      note:z.string().trim().min(10).max(1500),
      workFinished:z.literal(true),
    }),c.body);
    return unilateral.request(c.user,c.params.id,b);
  });
  r.post('/api/orders/:id/emergency-dispute', true, (c: AuthedCtx) => {
    const b=parse(z.object({reason:z.string().trim().min(10).max(1500)}),c.body);
    return unilateral.disagree(c.user,c.params.id,b.reason);
  });
  // Неоплата: клиент отказывается платить — сообщает мастер или сам клиент. Сразу поддержка и случай модератору.
  // not_done — клиент: работа не выполнена (причина обязательна); refuse — клиент отказывается без причины
  // (экран заранее напомнил ему условия оферты); client_refuses — мастер: клиент не платит.
  r.post('/api/orders/:id/nonpayment', true, async (c: AuthedCtx) => {
    const b = parse(z.object({ kind: z.enum(['not_done', 'refuse', 'client_refuses']), reason: z.string().max(500).optional() }), c.body);
    const o = await orders.mustSee(c.user, c.params.id);
    const who = orders.actorOf(c.user, o);
    if (await d.db.one(
      "select 1 from order_unilateral_closures where order_id=$1 and status in ('pending_client','disputed')",[o.id]))
      throw new HttpError(409,'use_emergency_response','Этот спор уже в аварийном порядке: ответьте через подтверждение или модерацию.');
    if (who !== 'client' && who !== 'performer') throw forbidden('Сообщить о неоплате могут участники заявки');
    if ((who === 'performer') !== (b.kind === 'client_refuses')) throw bad('bad_kind', 'Не тот вариант для вашей роли');
    if (!['arrived', 'working', 'awaiting_confirmation'].includes(o.status)) throw new HttpError(409, 'bad_status', 'Это решается на месте, пока сумма не подтверждена');
    const reason = (b.reason ?? '').trim();
    if (b.kind !== 'refuse' && reason.length < 5) throw bad('need_reason', 'Опишите коротко, что случилось');
    const label = { not_done: 'Клиент: работа не выполнена', refuse: 'Клиент отказывается платить без причины (условия оферты показаны)', client_refuses: 'Мастер: клиент отказывается платить' }[b.kind];
    const text = `${label}${reason ? `. ${reason}` : ''}`;
    const t = await support.open(c.user, { topic: 'Отказ от оплаты', text, orderId: o.id });
    await moderation.open({ kind: 'dispute', title: `Отказ от оплаты · заявка №${o.number}`, text, openedBy: c.user.id,
      targetId: b.kind === 'not_done' ? o.performer_id : o.client_id, orderId: o.id, ticketId: (t as any)?.id ?? null, priority: 2 });
    await orders.event(d.db, o.id, c.user.id, 'nonpayment', { kind: b.kind, reason });
    return orders.view(c.user, o.id);
  });
  // Мастер на заявке
  r.post('/api/orders/:id/late', performerRoles, (c: AuthedCtx) => onsite.late(c.user, c.params.id, parse(z.object({ minutes: z.number().int().min(5).max(240) }), c.body).minutes));
  r.post('/api/orders/:id/site-flags', performerRoles, (c: AuthedCtx) => onsite.flags(c.user, c.params.id, parse(z.object({ flags: z.array(z.string().max(30)).max(10) }), c.body).flags));
  r.post('/api/orders/:id/hint-check', performerRoles, (c: AuthedCtx) => onsite.hintCheck(c.user, c.params.id, parse(z.object({ result: z.enum(['yes', 'part', 'no']) }), c.body).result));
  r.get('/api/orders/:id/client-card', performerRoles, (c: AuthedCtx) => onsite.clientCard(c.user, c.params.id));
  r.post('/api/orders/:id/vehicle', performerRoles, (c: AuthedCtx) => onsite.fixVehicle(c.user, c.params.id, parse(z.object({
    brand: z.string().min(1).max(40).optional(), model: z.string().max(40).nullish(), year: z.number().int().min(1950).max(2100).nullish(), axles: z.number().int().min(2).max(5).nullish(),
  }), c.body)));
  r.post('/api/orders/:id/block-client', performerRoles, (c: AuthedCtx) => {
    const b = parse(z.object({ on: z.boolean(), reason: z.string().max(200).optional() }), c.body);
    return onsite.block(c.user, c.params.id, b.on, b.reason);
  });
  r.get('/api/performer/blacklist', performerRoles, (c: AuthedCtx) => onsite.blacklist(c.user));
  r.delete('/api/performer/blacklist/:id', performerRoles, (c: AuthedCtx) => onsite.unblock(c.user, c.params.id));
  r.post('/api/orders/:id/consult-finish', performerRoles, (c: AuthedCtx) => orders.finishConsult(c.user, c.params.id, parse(z.object({
    hints: z.array(z.string().min(1).max(40)).min(1).max(3), confidence: z.enum(['sure', 'likely', 'guess']), note: z.string().max(300).optional(),
  }), c.body)));
  r.post('/api/orders/:id/confirm', true, (c: AuthedCtx) => { const b = parse(z.object({ total: money.optional(), points: money.optional() }), c.body); return orders.confirmAmount(c.user, c.params.id, b.total, b.points ?? 0); });
  r.post('/api/orders/:id/dispute', true, (c: AuthedCtx) => orders.disputeAmount(c.user, c.params.id, parse(z.object({ reason: z.string().min(2).max(500) }), c.body).reason));
  r.post('/api/orders/:id/cancel', true, (c: AuthedCtx) => orders.cancel(c.user, c.params.id, parse(z.object({ reason: z.string().min(2).max(300) }), c.body).reason));
  r.post('/api/orders/:id/retry', true, (c: AuthedCtx) => orders.retry(c.user, c.params.id));
  // Торги
  r.get('/api/orders/:id/offers', true, (c: AuthedCtx) => {
    const sort = c.query.get('sort') ?? 'recommended';
    return auction.list(c.user, c.params.id, (['recommended', 'price', 'eta', 'distance', 'rating'].includes(sort) ? sort : 'recommended') as any);
  });
  r.post('/api/orders/:id/offers', performerRoles, async (c: AuthedCtx) => {
    await offers.requirePerformer(c.user);
    return auction.offer(c.user, c.params.id, parse(z.object({ price: money.optional() }), c.body).price);
  });
  r.delete('/api/orders/:id/offers', performerRoles, (c: AuthedCtx) => auction.withdraw(c.user, c.params.id));
  r.post('/api/orders/:id/offers/:offerId/choose', true, (c: AuthedCtx) => {
    // Older installed clients do not send reviewed terms. Keep their API contract.
    const {reviewed}=parse(z.object({reviewed:z.object({
      price:money.max(2147483647),hourPrice:money.max(2147483647).nullable(),
      etaMinutes:z.number().int().min(0).max(2147483647),
    }).strict().optional()}), c.body??{});
    return auction.choose(c.user,c.params.id,c.params.offerId,reviewed);
  });
  r.get('/api/performer/auctions', performerRoles, (c: AuthedCtx) => auction.open(c.user));
  r.get('/api/orders/:id/messages', true, (c: AuthedCtx) => {
    const mode = c.query.get('window');
    // Installed clients keep the historical default/after response contract.
    if (mode === null) return chat.list(c.user, c.params.id, Number(c.query.get('after') ?? 0));
    const cursorText = c.query.get('cursor');
    const limitText = c.query.get('limit') ?? '100';
    if ((mode !== 'latest' && mode !== 'before' && mode !== 'after') ||
        c.query.has('after') || !/^\d+$/.test(limitText) ||
        (mode === 'latest' ? cursorText !== null : cursorText === null || !/^\d+$/.test(cursorText)))
      throw bad('bad_cursor', 'Некорректное окно переписки');
    return chat.list(c.user, c.params.id, 0, {mode, limit:Number(limitText),
      ...(cursorText === null ? {} : {cursor:Number(cursorText)})});
  });
  r.get('/api/orders/:id/messages/request/:requestId', true, (c: AuthedCtx) =>
    chat.requestStatus(c.user,c.params.id,c.params.requestId));
  r.post('/api/orders/:id/messages', true, (c: AuthedCtx) => {
    const b = parse(z.object({ body: z.string().min(1).max(2000), kind: z.enum(['text', 'quick']).default('text'), requestId:z.string().uuid().optional() }), c.body);
    return chat.post(c.user, c.params.id, b.body, b.kind, b.requestId);
  });
  r.get('/api/orders/:id/reviews', true, (c: AuthedCtx) => reviews.forOrder(c.user, c.params.id));
  r.post('/api/orders/:id/review', true, (c: AuthedCtx) => reviews.leave(c.user, c.params.id, parse(z.object({
    stars: z.number().int().min(1).max(5), tags: z.array(z.string().max(60)).max(10).optional(), text: z.string().max(1000).optional(),
  }), c.body)));
  r.get('/api/orders/:id/payments', true, (c: AuthedCtx) => payments.forOrder(c.user, c.params.id));
  // Отзывы об исполнителе видят все; о клиенте — только исполнители, модераторы и он сам
  r.get('/api/users/:id/reviews', true, async (c: AuthedCtx) => {
    const t = await d.db.one<{ roles: string[] }>('select roles from users where id=$1', [c.params.id]);
    if (!t) throw notFound();
    const targetIsPerformer = t.roles.some((x) => (performerRoles as readonly string[]).includes(x));
    const meSees = c.user.id === c.params.id || c.user.roles.some((x) => (performerRoles as readonly string[]).includes(x) || x === 'admin' || x === 'moderator');
    if (!targetIsPerformer && !meSees) throw forbidden();
    return reviews.about(c.params.id);
  });

  // Tochka B2B invoice API: admin only, feature-flagged, no funds moved.
  // The exact legal VAT for principal service vs agent fee must be approved.
  const tochkaBuyerSchema = z.object({
    type: z.enum(['company', 'ip']),
    taxCode: z.string().regex(/^\d{10}(\d{2})?$/),
    secondSideName: z.string().min(2).max(255),
    kpp: z.string().regex(/^\d{9}$/).optional(),
    legalAddress: z.string().max(500).optional(),
    accountId: z.string().max(50).optional(),
    bankName: z.string().max(255).optional(),
    bankCorrAccount: z.string().max(30).optional(),
  }).refine(b => b.type === 'ip' ? b.taxCode.length === 12 : b.taxCode.length === 10,
    'ИНН не соответствует типу организации');
  const tochkaVatSchema = z.enum(['without_nds', 'nds_0', 'nds_5', 'nds_7', 'nds_10', 'nds_22']);
  r.post('/api/admin/payments/:id/tochka-invoice', ['admin'], (c: AuthedCtx) => {
    const b = parse(z.object({
      buyer: tochkaBuyerSchema,
      workVat: tochkaVatSchema,
      serviceVat: tochkaVatSchema,
    }), c.body);
    return requireTochkaInvoice().issue(c.params.id, c.user.id, b.buyer, b.workVat, b.serviceVat);
  });
  r.get('/api/admin/payments/:id/tochka-invoice', ['admin'],
    (c: AuthedCtx) => requireTochkaInvoice().local(c.params.id));
  r.get('/api/admin/payments/:id/tochka-invoice/bank-status', ['admin'],
    (c: AuthedCtx) => requireTochkaInvoice().status(c.params.id));
  r.post('/api/admin/payments/:id/tochka-invoice/email', ['admin'], (c: AuthedCtx) => {
    const b = parse(z.object({ email: z.string().email().max(254) }), c.body);
    return requireTochkaInvoice().email(c.params.id, b.email, c.user.id);
  });
  r.get('/api/admin/payments/:id/tochka-invoice/pdf', ['admin'], async (c: AuthedCtx) =>
    new Raw('application/pdf', await requireTochkaInvoice().pdf(c.params.id),
      { 'content-disposition': 'attachment; filename="traksos-invoice.pdf"' }));

  // Платёжный сервис ---------------------------------------------------------
  r.post('/api/payments/webhook', false, (c: Ctx) => payments.handleWebhook(c.body));
  if (!isProd || config.sandboxInstance) {
    // The real sandbox has an explicitly fake checkout page. No actual bank,
    // SMS or receipt is used, yet the production order/payment engine runs.
    if (config.sandboxInstance) {
      r.get('/api/dev/mock-pay/:id', false, async (c: Ctx) => {
        if (!(d.payments instanceof PersistentSandboxMockProvider) ||
            !/^sandbox_mock_[0-9a-f-]{36}$/.test(c.params.id)) throw notFound();
        const pay = await d.payments.getPayment(c.params.id);
        const rubles = (pay.total / 100).toLocaleString('ru-RU', {minimumFractionDigits:2,maximumFractionDigits:2});
        const html = `<!doctype html><html lang="ru"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>TrakSOS · учебная оплата</title>
        <style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#081923;
        color:#eff8ff;font:16px system-ui,sans-serif;padding:16px;box-sizing:border-box}
        main{max-width:550px;border:1px solid #426277;border-radius:18px;padding:30px;
        background:#152f3b}b{color:#ff993f}button,a{display:inline-block;padding:14px;
        border-radius:10px;background:#ff883e;color:#10232c;font-weight:750;border:0}
        small{display:block;color:#b9d2df;line-height:1.6;margin:16px 0}</style>
        <main><b>TRAKSOS · ТОЛЬКО ПЕСОЧНИЦА</b><h1>Вымышленная оплата</h1>
        <p>Сумма: <strong>${rubles} ₽</strong></p>
        <small>Деньги не списываются. После подтверждения реальные обработчики заявки
        изменят статусы и тестовые бухгалтерские проводки в отдельной базе.</small>
        <form method="post" action="/api/dev/mock-pay/${c.params.id}">
        <button type="submit">Подтвердить учебную оплату</button></form>
        <p><a href="/#/orders">Вернуться к заявкам</a></p></main></html>`;
        return new Raw('text/html; charset=utf-8',Buffer.from(html),{
          'cache-control':'no-store',
          'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        });
      });
    }
    r.post('/api/dev/mock-pay/:id', false, async (c: Ctx) => {
      const pay = await d.db.one<{capture_kind:string}>(
        'select kind as capture_kind from payments where provider_payment_id=$1',[c.params.id]);
      if (!pay) throw notFound();
      const status = pay.capture_kind === 'call_out' ? 'held' : 'captured';
      if (d.payments instanceof PersistentSandboxMockProvider) await d.payments.simulate(c.params.id,status);
      else if (d.payments instanceof MockProvider) d.payments.simulate(c.params.id,status);
      else throw notFound();
      const result = await payments.handleWebhook({paymentId:c.params.id});
      if (!config.sandboxInstance) return result;
      return new Raw('text/html; charset=utf-8',Buffer.from(
        '<!doctype html><html lang="ru"><meta charset="utf-8"><title>TrakSOS · Песочница</title>'+
        '<main style="background:#0d2230;color:#fff;min-height:100vh;padding:3rem;font:18px system-ui">'+
        '<h1>Учебная оплата принята</h1><p>Настоящие деньги не списывались.</p>'+
        '<a style="color:#ff994a" href="/#/orders">Открыть историю заявок</a></main></html>'),{
        'cache-control':'no-store','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      });
    });
  }

  // Модератор и админ -----------------------------------------------------------
  r.get('/api/admin/insurance-access', ['admin'], async () => {
    const policy = await settings.get('insurancePartners');
    const counts = await d.db.one<{ count: string }>(
      "select count(*)::text as count from users where 'insurer'=any(roles) and status='active'");
    return { primaryConfigured: !!config.insurerPrimaryPhone,
      registrationOpen: policy.registrationOpen, registeredCount: Number(counts?.count ?? 0) };
  });
  r.get('/api/admin/settings', ['admin'], () => settings.all());
  const dispatchCompareFields=z.object({
    auctionMinutes:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    sosAuctionSeconds:z.number().int().min(30).max(Number.MAX_SAFE_INTEGER),
    offerFloor:z.number().min(.5).max(1),
    offerCeil:z.number().min(1).max(2),
  }).partial().strict();
  r.get('/api/admin/settings/dispatch/compare',['admin'],async()=>({dispatch:await settings.dispatchForEdit()}));
  r.put('/api/admin/settings/dispatch/compare',['admin'],(c:AuthedCtx)=>{
    const {patch,expected}=parse(z.object({patch:dispatchCompareFields,expected:dispatchCompareFields}).strict(),c.body);
    const keys=Object.keys(patch).sort();
    if(!keys.length || keys.join(',')!==Object.keys(expected).sort().join(','))
      throw bad('dispatch_compare_fields','Набор изменённых и сверяемых полей должен совпадать');
    return settings.set('dispatch',patch,c.user.id,expected);
  });
  r.put('/api/admin/settings/:key', ['admin'], (c: AuthedCtx) => {
    if (!(c.params.key in defaultSettings)) throw notFound('Нет такой настройки');
    if(c.params.key==='dispatch'&&c.body?.ringSeconds!==undefined&&(!Number.isSafeInteger(c.body.ringSeconds)||c.body.ringSeconds<1))
      throw bad('invalid_ring_seconds','Длительность дозвона должна быть целым числом не менее 1 секунды');
    if(c.params.key==='legal'&&c.body?.email!==undefined&&(typeof c.body.email!=='string'||(c.body.email!==''&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.body.email))))
      throw bad('invalid_legal_email','Укажите корректный e-mail или оставьте поле пустым');
    if (c.params.key === 'dispatch' && c.body?.sosProgressive !== undefined) {
      const policy=parse(z.object({
        enabled:z.boolean(),
        stages:z.array(z.object({
          radiusKm:z.number().int().min(1).max(220),
          maxRoadEtaMinutes:z.number().int().min(5).max(180),
          waitSeconds:z.number().int().min(10).max(900),
        }).strict()).max(5),
      }).strict(),c.body.sosProgressive);
      if (policy.stages.length>0 && !validStages(policy.stages))
        throw bad('invalid_sos_stages','Этапы должны иметь возрастающие ограничения радиуса и дорожного ETA');
      if (policy.enabled && (!validStages(policy.stages)||!auction.roadEta))
        throw bad('road_eta_not_ready','Для включения этапов нужны согласованные пределы и серверный маршрутизатор');
      return settings.set('dispatch',{...c.body,sosProgressive:policy},c.user.id);
    }
    if (c.params.key === 'insurancePartners') {
      const input = parse(z.object({ registrationOpen: z.boolean() }).strict(), c.body);
      if (input.registrationOpen && !config.insurerPrimaryPhone)
        throw bad('insurer_number_missing', 'Сначала закрепите номер первого страхового агента в настройках сервера.');
      return settings.set('insurancePartners', input, c.user.id);
    }
    return settings.set(c.params.key as any, c.body ?? {}, c.user.id);
  });
  // Отдельная регистрация по решению администратора: роли задаются им,
  // но пароль и владение телефоном подтверждает сам пользователь через SMS.
  r.post('/api/admin/users/manual', ['admin'], (c: AuthedCtx) =>
    adminAccess.register(c.user, parse(z.object({
      phone: z.string().min(1).max(40), name: z.string().max(120).optional(),
      roles: z.array(z.enum(MANUAL_ROLES)).min(1).max(3),
      reason: z.string().trim().min(10).max(500),
    }).strict(), c.body)));
  r.post('/api/admin/users/primary-insurer-invite', ['admin'], (c: AuthedCtx) =>
    adminAccess.invitePrimaryInsurer(c.user, parse(z.object({
      phone: z.string().min(1).max(40), name: z.string().max(120).optional(),
      reason: z.string().trim().min(10).max(500),
    }).strict(), c.body)));
  // Внутренняя очередь: не отправлять персональные данные в публичный GitHub.
  r.get('/api/admin/developer-reports/receipts/:requestId',['admin'],(c:AuthedCtx)=>
    adminAccess.reportReceipt(c.user,parse(z.string().uuid(),c.params.requestId)));
  r.post('/api/admin/developer-reports', ['admin'], (c: AuthedCtx) =>
    adminAccess.fileReport(c.user, parse(z.object({
      phone: z.string().max(40).optional(), userId: z.string().uuid().optional(),
      category: z.enum(REPORT_CATEGORIES), details: z.string().trim().min(10).max(3000), requestId:z.string().uuid().optional(),
    }).strict(), c.body)));
  r.get('/api/admin/developer-reports', ['admin'], async (c: AuthedCtx) => {
    const raw=c.query.get('id');
    const id=raw===null?null:parse(z.string().uuid(),raw);
    return (await adminAccess.listReports(id)).map(report=>({...report,delivery_configured:developerReportDelivery.enabled}));
  });
  r.post('/api/admin/developer-reports/:id/resolve', ['admin'], (c: AuthedCtx) =>
    adminAccess.resolveReport(c.user, c.params.id));
  // Admin-only CRM. All operational facts are read from source-of-truth tables.
  // Export and metadata edits are audit-logged; no open public CSV endpoint.
  const registryQuery = z.object({
    q:z.string().max(120).optional(),role:z.enum(ROLES as [string,...string[]]).optional(),
    region:z.string().max(80).optional(),city:z.string().max(120).optional(),
    status:z.enum(['active','blocked']).optional(),
    verification:z.enum(['pending','approved','rejected']).optional(),
    specialty:z.string().max(60).optional(),
    activity:z.enum(['with_orders','without_orders','recent_30']).optional(),
    company:z.enum(['yes','no']).optional(),tag:z.string().max(50).optional(),
    kind:z.enum(['master','tow','service','ecu']).optional(),
    ratingMin:z.coerce.number().min(0).max(5).optional(),
    from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page:z.coerce.number().int().min(1).max(100000).optional(),
    pageSize:z.coerce.number().int().min(1).max(100).optional(),
  }).strict();
  r.get('/api/admin/registry', ['admin'], (c: AuthedCtx) =>
    adminRegistry.list(parse(registryQuery,Object.fromEntries(c.query.entries()))));
  r.post('/api/admin/registry/export', ['admin'], (c: AuthedCtx) =>
    adminRegistry.exportCsv(c.user,parse(registryQuery,c.body)));
  r.post('/api/admin/registry/:id/metadata', ['admin'], (c: AuthedCtx) =>
    adminRegistry.saveMetadata(c.user,c.params.id,parse(z.object({
      region:z.string().max(80).nullable().optional(),city:z.string().max(120).nullable().optional(),
      tags:z.array(z.string().max(40)).max(120).transform(normalizeRegistryTags).refine(tags=>tags.length<=12,'Не более 12 уникальных тегов').optional(),
      note:z.string().max(2000).optional(),
    }).strict(),c.body)));

  r.get('/api/admin/users', ['admin'], (c: AuthedCtx) => {
    const q = `%${(c.query.get('q') ?? '').replace(/[%_]/g, '')}%`;
    return d.db.query(
      `select u.id, u.phone, u.name, u.roles, u.status, u.rating::float as rating, u.rating_count, u.created_at,
              p.kind, p.verification, p.line_status, p.tax_status, p.is_priority
         from users u left join performer_profiles p on p.user_id = u.id
        where u.phone ilike $1 or coalesce(u.name,'') ilike $1 order by u.created_at desc limit 100`, [q]);
  });
  r.post('/api/admin/users/:id/roles', ['admin'], (c: AuthedCtx) =>
    admin.setRoles(c.user, c.params.id, parse(z.object({ roles: z.array(z.enum(ROLES as [string, ...string[]])).min(1) }), c.body).roles));
  r.get('/api/admin/users/:id', ['admin'], (c: AuthedCtx) => admin.userCard(c.params.id));
  r.get('/api/admin/users/:id/orders', ['admin'], (c: AuthedCtx) =>
    admin.userOrders(parse(z.string().uuid(),c.params.id),
      parse(z.enum(['client','performer']),c.query.get('role')),
      parse(z.coerce.number().int().min(0).max(100000),c.query.get('offset')??0)));
  r.get('/api/admin/search', ['admin'], (c: AuthedCtx) => admin.search(c.query.get('q') ?? '',
    parse(z.coerce.number().int().min(0).max(1000000),c.query.get('offset')??0)));
  // Case centre: always admin-only. Order IDs from linked stages resolve to one root.
  r.get('/api/admin/cases', ['admin'], (c: AuthedCtx) => {
    const q=c.query.get('q')??'', scope=c.query.get('scope')??'all';
    if(!['all','active','closed','moderated'].includes(scope))
      throw bad('bad_scope','Неизвестный раздел реестра');
    if(!c.query.has('limit')&&!c.query.has('before'))return adminCases.list(q,scope);
    const limit=c.query.has('limit')?Number(c.query.get('limit')):100;
    const before=c.query.get('before');
    if(before!==null&&!z.string().uuid().safeParse(before).success)
      throw bad('bad_cursor','Некорректный курсор реестра');
    return adminCases.listPage(q,scope,limit,before);
  });
  r.get('/api/admin/cases/:id/history', ['admin'], (c: AuthedCtx) => {
    const input=parse(z.object({
      kind:z.enum(['events','chat','vehicle_orders','vehicle_bookings']),
      before:z.string().min(1).max(80).optional(),
      limit:z.coerce.number().int().min(1).max(100).default(100),
    }),Object.fromEntries(c.query.entries()));
    return adminCases.historyPage(c.user,c.params.id,input.kind,input.limit,input.before??null);
  });
  r.get('/api/admin/cases/:id/export', ['admin'], (c: AuthedCtx) =>
    adminCases.exportOperationalCsv(c.user, c.params.id));
  r.get('/api/admin/cases/:id', ['admin'], (c: AuthedCtx) =>
    adminCases.detail(c.user, c.params.id));
  r.post('/api/admin/cases/:id/notes', ['admin'], (c: AuthedCtx) => {
    const input = parse(z.object({ comment: z.string().trim().min(5).max(1500), operationId: z.string().uuid().optional() }), c.body);
    return adminCases.note(c.user,c.params.id,input.comment,input.operationId);
  });
  r.post('/api/admin/payments/:id/refund', ['admin'], (c: AuthedCtx) => admin.refund(c.user, c.params.id, parse(z.object({
    amount: money.positive(), from: z.enum(['platform', 'performer']), reason: z.string().min(3).max(300),
  }), c.body), typeof c.headers['idempotency-key'] === 'string' ? c.headers['idempotency-key'] : undefined));
  r.get('/api/admin/payments/:id/refunds', ['admin'], (c: AuthedCtx) => d.db.query(
    `select id, amount, source_account, reason, status, provider_refund_id,
            bank_transfer_reference, bank_transferred_at, bank_confirmed_by, bank_confirmed_at,
            created_at, resolved_at
       from payment_refund_requests where payment_id=$1 order by created_at`, [c.params.id]));
  // Separate, explicit act: admin attests that the outgoing bank transfer
  // has ALREADY been executed. Does not initiate any transfer.
  r.post('/api/admin/payments/:id/refunds/:refundId/confirm-bank-transfer', ['admin'],
    (c: AuthedCtx) => admin.confirmInvoiceRefund(c.user, c.params.id, c.params.refundId,
      parse(z.object({
        transferReference: z.string().trim().min(3).max(120),
        transferredAt: z.string().datetime({ offset: true }),
        confirmedTransfer: z.literal(true),
      }), c.body)));
  r.post('/api/admin/payments/:id/refunds/:refundId/reconcile', ['admin'],
    (c: AuthedCtx) => admin.reconcileRefund(c.user, c.params.id, c.params.refundId));
  registerPaymentLedgerExceptionRoutes(r,d.db);
  registerIncidentAdminRoutes(r,d.db,d.incidentDeadlineStatus);
  // Read-only reconciliation of bank capture intents; no resend/refund/payment
  // can be initiated from these admin routes.
  r.get('/api/admin/payment-captures', ['admin'], () => d.db.query(
    `select i.id, i.order_id, i.payment_id, o.number as order_number,
            i.amount,i.client_fee,i.total,i.status,i.attempts,i.last_error,
            i.attempted_at,i.checked_at,i.settled_at,i.created_at
       from payment_capture_intents i join orders o on o.id=i.order_id
       where i.status<>'settled' order by i.created_at desc limit 200`));
  r.post('/api/admin/payment-captures/:id/reconcile', ['admin'], (c: AuthedCtx) =>
    payments.reconcileCapture(parse(z.string().uuid(), c.params.id)));
  r.get('/api/admin/payment-cancellations', ['admin'], () => d.db.query(
    `select i.id,i.order_id,i.payment_id,o.number as order_number,
            i.action,i.stage,i.amount_to_capture,i.refunded_amount,
            i.status,i.attempts,i.last_error,i.attempted_at,i.checked_at,i.created_at
       from payment_cancel_intents i join orders o on o.id=i.order_id
       where i.status<>'settled' order by i.created_at desc limit 200`));
  // GET-only bank reconciliation; this action cannot resend capture/cancel.
  r.post('/api/admin/payment-cancellations/:id/reconcile', ['admin'], (c: AuthedCtx) =>
    payments.reconcileCancellation(parse(z.string().uuid(), c.params.id)));
  // Creation reconciliation only replays the exact immutable YooKassa key
  // within a 23h window; expired cases require manual bank inspection.
  r.get('/api/admin/payment-creations', ['admin'], () => d.db.query(
    `select i.id,i.payment_id,i.order_id,o.number as order_number,
            i.status,i.attempts,i.first_sent_at,i.last_attempt_at,
            i.last_error,i.created_at,p.total,p.provider_payment_id
       from payment_create_intents i
       join payments p on p.id=i.payment_id
       join orders o on o.id=i.order_id
       where i.status<>'ready' order by i.created_at desc limit 200`));
  r.post('/api/admin/payment-creations/:paymentId/reconcile', ['admin'],
    (c: AuthedCtx) => payments.reconcileWorkPayment(
      parse(z.string().uuid(), c.params.paymentId)));
  r.post('/api/admin/performers/:id/adjust', ['admin'], (c: AuthedCtx) => admin.adjust(c.user, c.params.id, parse(z.object({
    amount: z.number().int(), reason: z.string().min(3).max(300), orderId: z.string().uuid().optional(),
  }), c.body)));
  r.post('/api/admin/users/:id/fee', ['admin'], (c: AuthedCtx) => {
    const b = parse(z.object({ pct: z.number().min(0).max(30).nullable(), reason: z.string().min(3).max(300) }), c.body);
    return admin.setClientFee(c.user, c.params.id, b.pct, b.reason);
  });
  r.post('/api/admin/users/:id/bonus', ['admin'], (c: AuthedCtx) => {
    const b = parse(z.object({ amount: z.number().int(), reason: z.string().min(3).max(300) }), c.body);
    return admin.bonus(c.user, c.params.id, b.amount, b.reason);
  });
  r.post('/api/admin/orders/:id/discount', ['admin'], (c: AuthedCtx) => {
    const b = parse(z.object({ amount: money, reason: z.string().min(3).max(300) }), c.body);
    return admin.discount(c.user, c.params.id, b.amount, b.reason);
  });
  r.post('/api/admin/performers/:id/offline', staff, (c: AuthedCtx) =>
    admin.forceOffline(c.user, c.params.id, parse(z.object({ reason: z.string().min(3).max(300) }), c.body).reason));
  r.post('/api/admin/orders/:id/resolve', ['admin'], (c: AuthedCtx) => admin.resolve(c.user, c.params.id, parse(z.object({
    action: z.enum(['complete', 'cancel']), workAmount: money.optional(), reason: z.string().min(3).max(300),
    stage: z.enum(['searching', 'accepted', 'en_route_first_half', 'en_route_second_half', 'arrived', 'performer_fault']).optional(),
  }), c.body)));
  r.post('/api/admin/users/:id/block', staff, async (c: AuthedCtx) => {
    const b = parse(z.object({ blocked: z.boolean(), reason: z.string().max(300).optional() }), c.body);
    // A moderator may help with abuse cases, but cannot disable a privileged account.
    if (!c.user.roles.includes('admin')) {
      const target = await d.db.one<{ roles: string[] }>('select roles from users where id=$1', [c.params.id]);
      if (!target || target.roles.some(r => r === 'admin' || r === 'moderator'))
        throw forbidden('Модератор не может блокировать сотрудников площадки');
    }
    await d.db.query('update users set status=$2 where id=$1', [c.params.id, b.blocked ? 'blocked' : 'active']);
    if (b.blocked) await d.db.query('delete from sessions where user_id=$1', [c.params.id]);
    await audit(c.user.id, b.blocked ? 'user.block' : 'user.unblock', c.params.id, b);
    return { ok: true };
  });
  r.post('/api/admin/performers/:id/verify', staff, async (c: AuthedCtx) => {
    const b = parse(z.object({ decision: z.enum(['approved', 'rejected', 'pending']), note: z.string().max(300).optional() }), c.body);
    return documents.decide(c.user, c.params.id, b.decision, b.note);
  });
  r.get('/api/admin/verification', staff, () => documents.queue());
  r.post('/api/admin/documents/:id', staff, (c: AuthedCtx) =>
    documents.review(c.user, c.params.id, parse(z.object({ status: z.enum(['approved', 'rejected']), note: z.string().max(300).optional() }), c.body)));
  r.post('/api/admin/performers/:id/priority', ['admin'], async (c: AuthedCtx) => {
    const b = parse(z.object({ isPriority: z.boolean() }), c.body);
    await d.db.query('update performer_profiles set is_priority=$2 where user_id=$1', [c.params.id, b.isPriority]);
    await audit(c.user.id, 'performer.priority', c.params.id, b);
    return { ok: true };
  });
  // Sensitive route history: administrator only, bounded result and retention.
  // Never expose these coordinates through the regular client order response.
  r.get('/api/admin/orders/:id/route', ['admin'], async (c: AuthedCtx) => {
    const order = await d.db.one<{ id: string; number: number; performer_id: string | null }>(
      'select id,number,performer_id from orders where id=$1', [c.params.id]);
    if (!order) throw notFound('Заявка не найдена');
    const points = await d.db.query<{ lat: number; lng: number; received_at: Date; performer_id: string }>(
      `select lat,lng,received_at,performer_id from (
         select lat,lng,received_at,performer_id,id from performer_route_samples
         where order_id=$1 and accepted = true and received_at >= now() - interval '30 days'
         order by received_at desc,id desc limit 1000
       ) samples order by received_at,id`, [order.id]);
    return { orderId: order.id, number: order.number, points,
      disclaimer: 'GPS points are unverified observations, not proof of arrival or distance' };
  });
  r.get('/api/admin/orders', ['admin'], (c: AuthedCtx) => d.db.query(
    `select o.id, o.number, o.status, o.service, o.is_sos, o.address, o.created_at, o.payment_method,
            o.call_out_amount, o.work_amount, c.phone as client_phone, p.name as performer_name
       from orders o join users c on c.id=o.client_id left join users p on p.id=o.performer_id
      where ($1::text is null or o.status=$1) order by o.created_at desc limit 200`, [c.query.get('status')]));
  r.get('/api/admin/chat/flagged', staff, () => d.db.query(
    `select m.id::int as id, m.order_id, m.body, m.created_at, u.phone from chat_messages m left join users u on u.id=m.sender_id
      where m.flagged order by m.id desc limit 200`));
  r.post('/api/admin/reviews/:id', staff, (c: AuthedCtx) =>
    reviews.moderate(c.user, c.params.id, parse(z.object({ disputed: z.boolean().optional(), hidden: z.boolean().optional() }), c.body)));
  r.post('/api/admin/offers', ['admin'], (c: AuthedCtx) => offers.publish(c.user, parse(z.object({
    audience: z.enum(['client', 'performer', 'insurer', 'inspection', 'privacy']), version: z.string().min(1).max(20), body: z.string().min(50).max(200_000),
    summary: z.string().max(500).optional(), effectiveAt: z.string().optional(),
  }), c.body)));
  r.get('/api/admin/offers', ['admin'], () => offers.history());
  r.get('/api/admin/offers/economics-audit', ['admin'], () => offers.economicsAudit());
  r.post('/api/admin/payouts/run', ['admin'], (c: AuthedCtx) => payments.runPayouts(c.user));
  r.post('/api/admin/payments/:id/invoice-paid', ['admin'], (c: AuthedCtx) => payments.markInvoicePaid(c.user, c.params.id));
  r.post('/api/admin/performers/:id/cash-debt-paid', ['admin'], (c: AuthedCtx) =>
    payments.cashDebtPaid(c.user, c.params.id, parse(z.object({ amount: money }), c.body).amount));
  r.get('/api/admin/agent-report', ['admin'], (c: AuthedCtx) => payments.agentReport(c.query.get('period') ?? '', c.query.get('performer') ?? undefined));
  r.get('/api/admin/audit', ['admin'], () => d.db.query('select * from audit_log order by id desc limit 200'));

  async function audit(actorId: string, action: string, target: string, data: unknown) {
    await d.db.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)', [actorId, action, target, data]);
  }

  // Обработчик HTTP ------------------------------------------------------------
  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const requestId = randomUUID();
    const origin = req.headers.origin;
    const cors: Record<string, string> = { 'x-request-id': requestId };
    if (origin && (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin))) {
      cors['access-control-allow-origin'] = origin;
      cors['access-control-allow-headers'] = 'authorization, content-type, idempotency-key';
      cors['access-control-expose-headers'] = 'x-request-id';
      cors['access-control-allow-methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
      cors['vary'] = 'origin';
    }
    if (req.method === 'OPTIONS') return send(res, 204, undefined, cors);
    const url = new URL(req.url ?? '/', 'http://x');
    if (d.technicalHttpMetrics && (url.pathname === '/api' || url.pathname.startsWith('/api/'))) {
      // Observe completed Node responses only; never record URL or request data.
      // A monitor attachment failure must not prevent the request from proceeding.
      try { d.technicalHttpMetrics.observeResponse(res); } catch { /* telemetry unavailable */ }
    }
    if (url.pathname.startsWith('/api/me/mini-') || url.pathname.startsWith('/api/admin/mini-subscriptions') || url.pathname.startsWith('/api/mini/subscription') || url.pathname==='/api/mini/garage' || url.pathname==='/api/mini/trailers' || url.pathname==='/api/mini/orders' || url.pathname.startsWith('/api/mini/private-reports')) cors['cache-control'] = 'no-store';
    if (url.pathname.startsWith('/api/trakbot/')) cors['cache-control'] = 'no-store';
    if (url.pathname.startsWith('/api/admin/mini-research')) cors['cache-control'] = 'no-store';
    if (url.pathname === '/api/admin/users/primary-insurer-invite') cors['cache-control'] = 'no-store';
    // Only registered route metadata may enter diagnostic storage/logs.
    let diagnosticPath = '/unmatched';
    let diagnosticMethod = 'UNKNOWN';
    if (/^\/api\/orders\/[^/]+\/parts-recommendation(?:\/|$)/.test(url.pathname)) cors['cache-control'] = 'no-store';
    // Private order details can include an active performer's GPS. Never cache them.
    if (req.method === 'GET' && /^\/api\/orders\/[^/]+$/.test(url.pathname)) cors['cache-control'] = 'no-store';
    try {
      const m = r.match(req.method ?? 'GET', url.pathname);
      if (!m) throw notFound('Нет такого адреса');
      diagnosticPath = m.route.template;
      diagnosticMethod = m.route.method;
      const limit = url.pathname === '/api/mini/private-reports' ? 500000 : url.pathname === '/api/mini/research/events' ? 4096 : url.pathname === '/api/performer/documents' || /^\/api\/insurance\/requests\/[^/]+\/policy$/.test(url.pathname)
        ? 8_000_000 : /^\/api\/orders\/[^/]+\/photos$/.test(url.pathname)
          ? 2_200_000 : 1_000_000;
      const rawBody = ['POST', 'PUT', 'PATCH'].includes(req.method!) ? await readBody(req, limit) : '';
      let body: any = {};
      if (rawBody) {
        try { body = JSON.parse(rawBody); } catch { throw bad('bad_json', 'Тело запроса — JSON'); }
      }
      const user = await auth.authenticate(bearer(req));
      if (user?.roles.includes('insurer') && !user.roles.some((r) => r === 'admin' || r === 'moderator') &&
          /^\/api\/(orders|vehicles|fleet|performer|base|services|bookings|qr)(?:\/|$)/.test(url.pathname))
        throw forbidden('Страховой аккаунт не является клиентским или рабочим кабинетом');
      const a = m.route.auth;
      if (a !== false) {
        if (!user) return send(res, 401, { error: 'unauthorized', message: 'Войдите по номеру телефона' }, cors);
        if (Array.isArray(a) && !a.some((role) => user.roles.includes(role)) && !user.roles.includes('admin')) throw forbidden();
      }
      const ctx: Ctx = { req, params: m.params, query: url.searchParams, body, user, ip: clientIp(req), rawBody, headers: req.headers };
      const out = await m.route.handler(ctx);
      send(res, 200, out === undefined ? { ok: true } : out, cors);
    } catch (e) {
      const { status, body } = errorBody(e);
      // Structured, privacy-minimal diagnostics are available through Docker's log driver.
      // Never log the request body, phone, password, SMS code, auth header or query string.
      // Registration failures are as important as login failures: a rejected
      // SMS request leaves users on the phone step. Record request ID/status
      // only; never the phone, message body, password or verification code.
      const authFailure = (diagnosticPath === '/api/auth/login' || diagnosticPath === '/api/auth/code') && status >= 400;
      if (status >= 500 || authFailure) {
        const category = status >= 500 ? 'http_server_error'
          : diagnosticPath === '/api/auth/code' ? 'auth_sms_request_rejected' : 'auth_login_rejected';
        // Always emit the minimal fallback event before attempting storage.
        console.error(JSON.stringify({
          event: category,
          requestId, at: new Date().toISOString(), method: diagnosticMethod,
          path: diagnosticPath, status, code: typeof body?.error === 'string' ? body.error.slice(0, 100) : 'error',
          ...(status >= 500 ? { errorType: e instanceof Error ? e.name : 'UnknownError' } : {}),
        }));
        const storage = await diagnosticWriteBudget.run(async () => {
          await d.db.query(
            'insert into diagnostic_events(request_id, category, method, path, status, code) values ($1,$2,$3,$4,$5,$6)',
            [requestId, category, diagnosticMethod, diagnosticPath, status,
             typeof body?.error === 'string' ? body.error.slice(0, 100) : 'error']);
          await purgeDiagnostics();
        });
        if (storage !== 'stored') {
          console.error(JSON.stringify({ event: 'diagnostics_storage_unavailable', requestId, outcome: storage }));
        }
      }
      send(res, status, { ...body, requestId }, cors);
    }
  }

  return { handle, hub, auth, settings, orders, orderPhotos, payments, auction, documents, admin, support, unilateral, developerReportDelivery, warranty, warrantyRemediation, warrantyRecourse, profiles, chat, reviews, offers, notifier, privacy, ops, orderSla, plannedVisitMaintenance, plannedSandboxStart, router: r };
}

export type App = ReturnType<typeof createApp>;

export function bearer(req: http.IncomingMessage) {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return h.slice(7);
  const u = new URL(req.url ?? '/', 'http://x');
  // Query-string bearer tokens must never authorize normal HTTP/API requests.
  // Legacy installed APKs may still use /ws?token= until the WS migration gate.
  return u.pathname === '/ws' ? u.searchParams.get('token') : null;
}

function clientIp(req: http.IncomingMessage) {
  const remote = req.socket.remoteAddress ?? '';
  // Forwarded IPs may affect security controls and SMS spending.
  // Trust them only from our private reverse proxy, and only when explicitly enabled.
  const privatePeer = /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:(127|10|192\.168)\.|fc|fd)/i.test(remote);
  if (config.trustProxy && privatePeer) {
    const f = req.headers['x-forwarded-for'];
    const forwarded = (Array.isArray(f) ? f[0] : f)?.split(',')[0].trim();
    if (forwarded && isIP(forwarded)) return forwarded;
  }
  return remote;
}
