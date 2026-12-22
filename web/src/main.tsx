import {applyTrakBotStill,readTrakBotStill} from './trakbotMotion.ts';
import { publicOperatorContacts } from './publicOperatorContacts.ts';
import './publicOperatorContacts.css';
import {GuestPartnerMapScope} from './screens/guestPartnerMapScope20261211.tsx';
import './styles.css';
import './screens/shopBuyer.css';
import './screens/miniHistoryActions20261212.css';
import './partnerQueue20261211.css';
import './reducedMotion.css';
try { if (localStorage.getItem('traksos.reduceMotion') === '1') document.documentElement.classList.add('traksos-reduced-motion'); }
catch { /* Storage may be unavailable in private/locked-down browsers; keep the site usable. */ }
import './cabinetPremium.css';
import './trackVisual.css';
import './trackSearch.css';
import './trackReference.css';
import './trackMatch.css';
import './clientDashboardLatest.css';
import './premiumVehiclePolish.css';
import './roleShared20261119.css';
// Insurance-only refinement follows the approved global visual canon.
import './insurancePremiumStates.css';
import './insuranceInlineValidation20261123.css';
// Mobile browser and Android use separate approved responsive layers.
import './mobileBrowser.css';
import './androidApproved20261119.css';
import './trakbotDock.css';
import './trakbotGuideMascot.css';
import './trakbotMascot.css';
import './techbase.css';
import './screens/techFigureZoom.css';
import './trainingPractice.css';
import './scenarioCourses.css';
// Approved public design is loaded last: previous role/guest CSS may not overwrite it.
import './currentApproved20261119.css';
import './approvedHeroImage20261119.css';
import './stoWorkdeskApproved20261120.css';
import './approvedBottomNavigation20261120.css';
// Current courier/insurance mobile role overlays (before final owner-approved layers).
import './approvedAndroidRoles20261120.css';
// Final approved 20 Nov desktop cabinet language; Android remains separately approved.
import './desktopCabinetsOwner20261120.css';
import './screens/technicalCases.css';
import './screens/inspectionQueueOpen20261212.css';
// Shared approved logo, cinematic empty illustrations and service art for PC, browser and APK WebView.
import './approvedCrossPlatformVisuals.css';
// Functional PC workspaces, mounted only >=1000px; Android layouts remain unchanged.
import './approvedPcCabinets20261120.css';
import './androidDesignReview.css';
// Last Android-only layer: prevent older desktop/mobile rules from hiding approved visuals.
import './androidOwnerVisualAlignment20261120.css';
// Android secondary routes and functional role menu; never restyle approved dashboards.
import './androidInternalSections20261120.css';
// Approved mobile fleet subpage replaces the former oversized desktop management cards.
import './approvedFleetMobile20261121.css';
// The native bridge does not turn into the PC website when a tablet exceeds 899px.
import './nativeWide20261121.css';
// Approved inner public pages share the 20 November graphite/orange desktop contract.
import './approvedPublicInner20261120.css';
// Approved inner 617/618 visuals decorate existing functional pages only.
import './approvedInnerExperience.css';
import './screens/deskHistoryReadability20261210.css';
import './androidInnerStudio20261121.css';
import './approvedInnerDepth20261121.css';
import './approvedStaffInnerCompact20261121.css';
// Auth opens as a browser-only sheet above the approved landing, never a new visual page.
import './authOverlay20261122.css';
// Final narrowly-scoped owner review corrections; approved assets remain unchanged.
import './ownerVisualFixes20261122.css';
// Owner-approved metallic-amber service icon styling, scoped to existing cards.
import './trakServicePremium20261123.css';
// Authorised mobile cookie consent must sit above the fixed role navigation.
import './mobileCookieSafeArea20261123.css';
import './screens/supportThreadActions20261213.css';
import { createRoot } from 'react-dom/client';
import { Component, Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { get, post, getToken, getSessionEpoch, connectWs, API_URL, onEvent, ApiError } from './api.ts';
import { MeCtx, ToastProvider, useRoute, useToast, type Me } from './ui.tsx';
import { native } from './native.ts';
import { guestCustomerDestination, guestMapStationChoice } from './guestCatalog.ts';
// Native bridge is present before the bundled application starts.
document.documentElement.classList.toggle('traksos-browser', !native.isApp);
document.documentElement.classList.toggle('traksos-native', native.isApp);
document.documentElement.classList.add('traksos-compact-guest');
import { Login } from './screens/login.tsx';
import { FleetStaffPilot, useFleetStaffLink } from './screens/fleetStaffPilot.tsx';
import { PlatformStaffPilot, usePlatformStaffLink } from './screens/platformStaffPilot.tsx';
import { DemoPreviewGate } from './screens/demoPreview.tsx';
import { AndroidDesignReview } from './screens/androidDesignReview.tsx';
import { NavGlyph } from './navGlyph.tsx';
import { MobileRoleMenu } from './mobileRoleMenu.tsx';
import { CABINET_LANDINGS, canOpenCabinetMode, fallbackCabinetMode, hybridCabinetChoices, type CabinetMode } from './cabinetMode.ts';
import { HybridCabinetSwitch } from './hybridCabinetSwitch.tsx';
import {AccountMenuDetails} from './accountMenuDetails.tsx';
import {groupCabinetMenu, webCabinetMenuGroups} from './cabinetMenuGroups.ts';
import { MobileSectionChrome } from './mobileSectionChrome.tsx';
import { ApprovedInnerHero, ApprovedInnerRail } from './approvedInnerExperience.tsx';
import { SandboxEnter, SandboxModeBadge } from './screens/isolatedSandbox.tsx';
import { GuestCompany, GuestNotFound, GuestOffers } from './screens/guestInfo.tsx';

import { SiteQuickSearch, guestTechBase } from './screens/siteQuickSearch.tsx';
import { Invite } from './screens/invite.tsx';
import { PerformerHub, ScheduleSection, AboutSection, PhoneSection, CarsSection, TaxSection, MoneySection, FilterSection, LevelSection } from './screens/performerCabinet.tsx';
import { MasterWorkTemplates } from './screens/masterWorkTemplates.tsx';
import { Consult, Home, Sos, NewOrder, standaloneMasterFormFamily, Orders, Garage, Profile, logout } from './screens/client.tsx';
import { Order } from './screens/order.tsx';
import { WarrantyClaimPage } from './screens/warrantyClaims.tsx';
import { EcuHandoffPage } from './screens/ecuHandoffs.tsx';
import { Work, IncomingCall, PerformerGpsProvider } from './screens/performer.tsx';
import { AndroidMasterChats, useMobileWorkspace } from './screens/androidWorkspaces.tsx';
import { PerformerOrderWindow } from './screens/performerOrderWindow.tsx';
import { Admin } from './screens/admin.tsx';
import { MiniResearchAdmin } from './screens/miniResearchAdmin.tsx';
import { MiniCabinet } from './screens/miniCabinet.tsx';
import { Documents } from './screens/documents.tsx';
import { OfferGate, OfferPage } from './screens/offers.tsx';
import { AdminUser } from './screens/adminUser.tsx';
import { BaseHome, BaseCar, BaseSetup, BaseMoney, AdminServicePayouts, ServicesList, CenterPage, PublicMapStation, BookForm, BookingPage } from './screens/base.tsx';
import { Fleet, QrJoin } from './screens/fleet.tsx';
import { Help } from './screens/help.tsx';
import { TechBase } from './screens/techbase.tsx';
import { PublicTechBase } from './screens/publicTechBase.tsx';
import { TechMaterialVersion } from './screens/techMaterialVersion.tsx';
import { PlatformIntro } from './screens/platformIntro.tsx';
import { EconomicsPage } from './screens/economicsGuide.tsx';
import { ScenarioLesson } from './screens/scenarioEncyclopedia.tsx';
import { TrakBotChat, TechCodes } from './screens/trakbot.tsx';
import { DriverAir } from './screens/driverAir.tsx';
import { TrakBotDock } from './trakbotDock.tsx';
import { useNotificationInboxSummary } from './useNotificationInboxSummary.ts';
import { firstRoleTourRequiredHere, isFirstRoleTourCustomer } from './screens/firstRoleTour.ts';
import { TrakBotGuideMascot } from './trakbotGuideMascot.tsx';
import { requestTrakBotOpen } from './trakbotEvents.ts';
import { TrakAppPhone } from './trakAppPhone.tsx';
import { APPROVED_VISUALS } from './approvedVisuals.ts';
import { RepairCases, TechnicalCasesReview } from './screens/technicalCases.tsx';
import { Training } from './screens/training.tsx';
import { TrainingPractice } from './screens/roleTrainingPractice.tsx';
import { ContextHelp } from './screens/contextHelp.tsx';
import { PricingLaboratory } from './screens/pricingLaboratory.tsx';
import { FirstRoleTour, FirstRoleTourSettings, RoleTour, requestRoleTour, useRoleTourMenuVisible, useRoleTourPending } from './screens/roleTour.tsx';
import { Rules } from './screens/rules.tsx';
import { PublicShopBrowse } from './screens/PublicShopBrowse.tsx';
import { Shop, ShopCart, ShopHistory, ShopNoticeOrder } from './screens/shop.tsx';
import { TrakBotParts } from './screens/trakbotParts.tsx';
import { CourierNoticeOrder } from './screens/courierNoticeOrder.tsx';
import { Privacy } from './screens/privacy.tsx';
import { ModCase, Appeal, MyReviews } from './screens/moderation.tsx';
import { ModeratorDesk } from './screens/moderatorDesk.tsx';
import { AdminTestCenter } from './screens/adminTestCenter.tsx';
import { FeedbackPrompt } from './screens/feedbackPrompt.tsx';
import { SupportList, SupportNew, SupportThread, Notifications } from './screens/support.tsx';
import { classifyDiagnosticOrigin, diagnosticOriginQuery, type DiagnosticOrigin } from './screens/supportDiagnosticOrigin.ts';
import { InsurerCabinet, InsurerChats } from './screens/insurer.tsx';
import { CourierDesk, CourierDelivery } from './screens/courier.tsx';
import { ApprovedPcDesk, type ApprovedPCRole } from './screens/approvedPcCabinets20261120.tsx';
import { InsuranceApplication,InsuranceThread } from './screens/insuranceFlow.tsx';
// Injected by the exact same BUILD_REV that powers /api/health in the VPS image.
declare const __TRAKSOS_BUILD_REV__: string;
const BROWSER_BUILD_REV = __TRAKSOS_BUILD_REV__;

/** Last-resort screen protection: a broken widget must not produce a blank website. */
class ScreenErrorBoundary extends Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    console.error('[TrakSOS] Section failed to render:', error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="app">
      <main className="stack" style={{ padding: 24, maxWidth: 640, margin: '40px auto' }}>
        <h1>Не удалось открыть раздел</h1>
        <p className="sub">Возникла ошибка отображения. Ваши данные не удалены. Можно вернуться на главную или обновить страницу.</p>
        <div className="row">
          <a className="btn" href="#/" onClick={() => { this.setState({ failed: false }); }}>На главную</a>
          <button className="btn ghost" type="button" onClick={() => location.reload()}>Обновить страницу</button>
        </div>
      </main>
    </div>;
  }
}

/* Denied routes never fall back to an obsolete role Home screen. */
function UnavailableRole({label}:{label:string}) {
  return <main className="tr-approved-route-unavailable" aria-label={label}>
    <span className="tr-approved-route-eyebrow">TRAKSOS · ЛИЧНЫЙ КАБИНЕТ</span>
    <h1>{label}</h1>
    <p>Этот раздел недоступен для вашей роли. Другой кабинет не открывается автоматически.</p>
    <a href="#/" className="btn">Вернуться в свой рабочий кабинет</a>
  </main>;
}
type Mode = CabinetMode;
const PERFORMER_ROLES = ['master', 'tow', 'service'];



// Every public catalogue route opens the same browser auth sheet.
// Only About and published legal documents remain readable to guests.
type ReportOriginMemory = {account:string;selectedMode:Mode;token:string;origin:DiagnosticOrigin};
// Top-level URL recognition only, not a permission check. Known protected
// roots still use the normal sign-in shell, and legacy subroutes keep their
// existing handling. Keep in sync with App's route cases and public entries.
const knownGuestWebRoots = new Set([
  'login','register','join','reset','activate','preview','android-review','explore',
  'company','offers','sandbox-enter','as','sos','new','order','ecu-handoff',
  'warranty','orders','garage','profile','mini-diagnostic','menu','invite','r',
  'work','base','services','booking','platform-staff','fleet-staff','fleet',
  'inspections','courier','insurance','help','economics','learn','trakbot','air',
  'techbase','tech','training','practice','pricing-lab','rules','shop-notice',
  'shop','privacy','qr','appeal','reviews','admin','moderation','offer','support',
  'notifications',
]);

function WebsiteStart({status,title,children}:{
  status?:string; title?:string; children?:ReactNode;
}) {
  return <main className="traksos-web-start">
    <section className="traksos-web-start-card" aria-labelledby="traksos-first-heading">
      <p className="traksos-web-start-brand">Trak<span>SOS</span></p>
      <h1 id="traksos-first-heading">{title??'Помощь грузовикам в дороге'}</h1>
      {!title&&<p className="traksos-web-start-copy">Выездной мастер, эвакуация и грузовые СТО.</p>}
      {status&&<p className="traksos-web-start-status" role="status">{status}</p>}
      {children}
    </section>
  </main>;
}

function App() {
  const route = useRoute();
  // Survive the keyed screen error boundary, but never persist across reloads.
  const reportOriginRef=useRef<ReportOriginMemory|null>(null);
  const toast = useToast();
  const [me, setMe] = useState<Me | null>(null);
  // The inbox high-water mark survives route-keyed Shell recreation, never an auth epoch.
  const inbox = useNotificationInboxSummary(me?.id ?? null, route[0]==='notifications');
  useLayoutEffect(()=>{
    const sync=()=>applyTrakBotStill(readTrakBotStill(me?.id));
    sync();
    const onStorage=(evt:StorageEvent)=>{if(evt.key===null||evt.key==='traksos.trakbotStill:'+me?.id)sync();};
    window.addEventListener('storage',onStorage);
    return ()=>window.removeEventListener('storage',onStorage);
  },[me?.id]);
  const firstTourPending=useRoleTourPending(me?.id);
  const [ready, setReady] = useState(false);
  const [profileUnverified, setProfileUnverified] = useState(false);
  const [revisionRetry, setRevisionRetry] = useState(0);
  const revisionRetryButton=useRef<HTMLButtonElement|null>(null);
  const restoreRevisionRetryFocus=useRef(false);
  const revisionUpdateInFlight=useRef(false);
  const [revisionUpdating, setRevisionUpdating] = useState(false);
  const [revisionUpdateError, setRevisionUpdateError] = useState('');
  // A stale PWA/service-worker bundle must NEVER quietly render yesterday's
  // dashboard against a newly deployed API. Native APK versions are allowed
  // to lag the server and have a separate compatibility contract.
  const [browserRevision, setBrowserRevision] = useState<'checking'|'ok'|'stale'|'unverified'>(() =>
    native.isApp || !/^[a-f0-9]{40}$/.test(BROWSER_BUILD_REV) ? 'ok' : 'checking');
  const guestPath = route.join('/');
  const previousGuestPath = useRef<string|null>(null);
  const guestHomeActionOrigin=useRef<{path:string;index:number;desktop:boolean}|null>(null);
  const guestHomeActionSelector='#public-home a[href], #public-home button.public-button-partner';
  const guestHomeHref=(control:HTMLElement)=>control.tagName==='BUTTON'?'#/join':control.getAttribute('href')??'';
  useEffect(()=>{
    if(native.isApp||me)return;
    const remember=(e:MouseEvent)=>{
      if(e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!['','#/'].includes(location.hash))return;
      const a=e.target instanceof Element?e.target.closest<HTMLElement>(guestHomeActionSelector):null;
      const href=a?guestHomeHref(a):'';
      if(!a||!(href==='#/join'||/^#\/explore\/[a-z-]+$/.test(href)))return;
      const links=Array.from(document.querySelectorAll<HTMLElement>(guestHomeActionSelector))
        .filter(link=>guestHomeHref(link)===href);
      guestHomeActionOrigin.current={path:href.slice(2),index:links.indexOf(a),desktop:matchMedia('(min-width: 900px)').matches};
    };
    const reset=()=>{guestHomeActionOrigin.current=null;};
    document.addEventListener('click',remember,true);
    window.addEventListener('traksos-auth-session-change',reset);
    return()=>{
      document.removeEventListener('click',remember,true);
      window.removeEventListener('traksos-auth-session-change',reset);
      reset();
    };
  },[me]);
  useLayoutEffect(()=>{
    const previous=previousGuestPath.current;
    previousGuestPath.current=guestPath;
    const origin=guestHomeActionOrigin.current;
    if(origin&&guestPath!==''&&guestPath!==origin.path)guestHomeActionOrigin.current=null;
    if(!ready||browserRevision!=='ok'||me||native.isApp||guestPath!==''||document.activeElement!==document.body)return;
    let actionTarget:HTMLElement|null=null;
    if(origin&&previous===origin.path&&origin.desktop===matchMedia('(min-width: 900px)').matches){
      const links=Array.from(document.querySelectorAll<HTMLElement>(guestHomeActionSelector))
        .filter(link=>guestHomeHref(link)==='#/'+origin.path);
      const link=links[origin.index];
      const details=link?.closest('details');
      // When the source was a submenu, its closed disclosure is the same visible return point.
      actionTarget=(details&&(!details.open||origin.path==='join') ? details.querySelector<HTMLElement>('summary') : link)??null;
      if(actionTarget&&!actionTarget.getClientRects().length)actionTarget=null;
    }
    const target=actionTarget??(previous==='login'
      ? document.querySelector<HTMLElement>('.owner20-signin, .guest-header-actions a[href="#/login"]')
      : previous==='offer/privacy'&&history.state?.traksosHomePrivacyReturn===true
        ? document.querySelector<HTMLElement>('.site-footer a[data-home-privacy]')
        : null);
    if(!target)return;
    const frame=requestAnimationFrame(()=>{
      if(!target.isConnected||document.activeElement!==document.body)return;
      target.focus({preventScroll:true});
      const box=target.getBoundingClientRect();
      if(box.top<0||box.bottom>innerHeight)target.scrollIntoView({block:'center',behavior:'instant'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[guestPath,me,ready,browserRevision]);
  useEffect(() => {
    if (browserRevision !== 'checking') return;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 6000);
    let active = true;
    void fetch('/api/health', { cache: 'no-store', signal: abort.signal })
      .then(async response => response.ok ? await response.json() : null)
      .then(result => {
        if (!active) return;
        const serverRevision = result?.buildRevision;
        setBrowserRevision(typeof serverRevision === 'string' && /^[a-f0-9]{40}$/.test(serverRevision)
          ? (serverRevision !== BROWSER_BUILD_REV ? 'stale' : 'ok') : 'unverified');
      }).catch(() => { if (active) setBrowserRevision('unverified'); })
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); abort.abort(); };
  }, [browserRevision, revisionRetry]);
  useLayoutEffect(()=>{
    if(browserRevision==='checking'||!restoreRevisionRetryFocus.current)return;
    restoreRevisionRetryFocus.current=false;
    if(browserRevision==='unverified')revisionRetryButton.current?.focus();
  },[browserRevision]);
  useEffect(() => {
    if (browserRevision !== 'unverified') return;
    const retry = () => { setBrowserRevision('checking'); setRevisionRetry(n=>n+1); };
    window.addEventListener('online',retry);
    return () => window.removeEventListener('online',retry);
  }, [browserRevision]);
  const [mode, setModeState] = useState<Mode>(() => (localStorageGet('traksos.mode') as Mode) || 'client');
  const setMode = (m: Mode) => { setModeState(m); localStorageSet('traksos.mode', m); };

  const reloadSequence = useRef(0);
  const settledIdentityEpoch = useRef(-1);
  const reload = useCallback(async () => {
    // Rapid reconnect/focus/role-switch can launch several /api/me reads for
    // the SAME bearer token. Only the latest should update React or the
    // offline navigation identity; earlier responses may contain old roles.
    const requestSequence = ++reloadSequence.current;
    const requestToken = getToken();
    const requestEpoch = getSessionEpoch();
    // A guest is already ready, but a newly issued bearer is not yet a
    // verified identity. Keep role-switch navigation waiting across any
    // superseding /api/me read until the newest read settles.
    if (settledIdentityEpoch.current !== requestEpoch) setReady(false);
    if (!requestToken) {
      settledIdentityEpoch.current = requestEpoch;
      try { localStorage.removeItem('traksos.offlineIdentity'); } catch { /* */ }
      setMe(null); setProfileUnverified(false); setReady(true); return;
    }
    try {
      const m = await get<Me>('/api/me');
      // An old /api/me may finish after logout, expiration or another login.
      // Never resurrect the previous identity or cache it for offline mode.
      if (getToken() !== requestToken || getSessionEpoch() !== requestEpoch || requestSequence !== reloadSequence.current) return;
      setMe(m); setProfileUnverified(false);
      // Store only a minimal identity for read-only UI navigation without a network;
      // NEVER persist orders, chat, document images or the user's personal profile.
      try {
        localStorage.setItem('traksos.offlineIdentity', JSON.stringify({
          id: m.id, roles: m.roles, owner_id: m.owner_id, at: Date.now()
        }));
      } catch { /* private mode */ }
      // Первый вход исполнителя — сразу его кабинет
      if (!localStorageGet('traksos.mode') && m.roles.includes('courier')) setMode('courier');
      else if (!localStorageGet('traksos.mode') && m.roles.some((r) => PERFORMER_ROLES.includes(r)) && !m.roles.includes('client')) setMode(m.roles.includes('service') && !m.roles.some((r) => r === 'master' || r === 'tow') ? 'service' : 'performer');
    } catch (error) {
      // A failed request from a previous session must not clear or overwrite
      // the current account, including its read-only offline identity.
      if (getToken() !== requestToken || getSessionEpoch() !== requestEpoch || requestSequence !== reloadSequence.current) return;
      if (error instanceof ApiError && (error.code === 'network' || error.status >= 500) && getToken()) {
        setProfileUnverified(true);
        if(error.status >= 500){setMe(null);return;}
        try {
          const identity = JSON.parse(localStorage.getItem('traksos.offlineIdentity') ?? 'null');
          if (identity && typeof identity.id === 'string' &&
              Array.isArray(identity.roles) && Date.now() - identity.at < 24 * 60 * 60 * 1000) {
            setMe({ id: identity.id, roles: identity.roles, owner_id: identity.owner_id ?? null,
              phone: '', name: null, company_name: null, company_inn: null,
              rating: null, rating_count: 0, performer: null });
          } else setMe(null);
        } catch { setMe(null); }
      } else {
        setProfileUnverified(false);
        // 401/403: an expired or forbidden session must not use an old identity.
        try { localStorage.removeItem('traksos.offlineIdentity'); } catch { /* */ }
        setMe(null);
      }
    } finally {
      if (requestSequence === reloadSequence.current && getSessionEpoch() === requestEpoch && getToken() === requestToken) {
        settledIdentityEpoch.current = requestEpoch;
        setReady(true);
      }
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    const syncExternalSession = () => {
      // An account changed in a sibling browser tab. Do not leave its
      // previous orders, drafts, routes or role-specific UI mounted here.
      // A service selected in this tab belongs to its previous account flow,
      // not to a new customer signed in from a different tab.
      try {
        sessionStorage.removeItem('traksos.pendingLandingAction');
        sessionStorage.removeItem('traksos.pendingCatalogChoice');
      } catch { /* Restricted private browsing */ }
      setMe(null);
      setProfileUnverified(false);
      setReady(false);
      location.replace('#/');
      void reload();
    };
    window.addEventListener('traksos-auth-external-change', syncExternalSession);
    return () => window.removeEventListener('traksos-auth-external-change', syncExternalSession);
  }, [reload]);
  useEffect(() => {
    // The transport invalidated the session: unmount protected workspaces
    // immediately instead of showing "already logged in" at #/login.
    const expire = () => {
      try { localStorage.removeItem('traksos.offlineIdentity'); } catch { /* */ }
      setMe(null);
      setProfileUnverified(false);
      setReady(true);
    };
    window.addEventListener('traksos-auth-expired', expire);
    return () => window.removeEventListener('traksos-auth-expired', expire);
  }, []);
  // Android system Back and browser history navigation do not invoke the
  // Login dialog's Back handler. Abandoned service selections must not send
  // the next unrelated login to an old booking or assistant page. Keep the
  // intent while explicitly moving from service to login/registration/reset.
  useEffect(() => {
    // Real service deep links keep their selection until sign-in, but retired
    // catalogue links must NEVER reuse the previous service from this tab.
    const publicTech = !native.isApp && route.length === 2 && route[0] === 'explore' && route[1] === 'tech';
    const knownExplore = !publicTech && route[0] === 'explore' && guestCustomerDestination(route[1]) !== null;
    if (!ready || profileUnverified || me || knownExplore ||
        ['login','register','reset','activate'].includes(route[0] ?? '')) return;
    try {
      sessionStorage.removeItem('traksos.pendingLandingAction');
      sessionStorage.removeItem('traksos.pendingCatalogChoice');
    } catch { /* Restricted private browsing */ }
  }, [ready, me?.id, route.join('/')]); // eslint-disable-line
  // Authenticated bookmarks must resolve to the user's real workspace, not
  // resurrect a guest-only service preview or a dead legacy route.
  useEffect(() => {
    if (!ready || !me || route[0] !== 'explore') return;
    // A stale render must not overwrite a newer signedIn() destination.
    if (!location.hash.startsWith('#/explore/')) return;
    // Public-service bookmarks and clicks from an already signed-in client
    // must enter the same real working section as after new authentication.
    // A parallel signedIn() may still choose its own QR/partner destination;
    // it will update the hash after this effect without reopening the guest UI.
    const customer = me.roles.includes('client') || me.roles.includes('driver');
    // Already-authenticated clicks must not survive into a later unrelated
    // login. Successful sign-in consumed the hint before reload() above.
    try {
      sessionStorage.removeItem('traksos.pendingLandingAction');
      sessionStorage.removeItem('traksos.pendingCatalogChoice');
    } catch { /* Restricted private browsing */ }
    const mapChoice=route[1]==='sto' && route.length===3?guestMapStationChoice(route[2]):undefined;
    location.replace((customer ? guestCustomerDestination(route[1],mapChoice?'sto/'+mapChoice:null) : null) ?? '#/');
  }, [ready, me?.id, route.join('/')]); // eslint-disable-line
  useEffect(() => {
    // Refresh the role/profile when the device reconnects or returns to foreground.
    // Live orders are always re-read from the API; no mutation is queued offline.
    const refresh = () => { if (getToken()) reload(); };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [reload]);
  // #/as/client, #/as/performer, #/as/admin — переключить кабинет и открыть его главную
  useEffect(() => {
    const [x, m] = route;
    if (x !== 'as' || !ready || profileUnverified) return;
    // useRoute updates on hashchange; a newer navigation must win over
    // a render still carrying the old role-switch route.
    const liveRoute = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
    if (liveRoute[0] !== 'as' || liveRoute[1] !== m) return;
    if (!me) { location.replace('#/login'); return; }
    const target = canOpenCabinetMode(me.roles, m) ? m
      : canOpenCabinetMode(me.roles, mode) ? mode : fallbackCabinetMode(me.roles);
    setMode(target);
    location.replace('#/' + CABINET_LANDINGS[target]);
  }, [route.join('/'), ready, me?.id, me?.roles.join(','), mode]); // eslint-disable-line
  useEffect(() => {
    if (!ready || profileUnverified) return; // Keep the native token until the initial auth check finishes.
    if (!me) {
      // Logout/revoked session must also clear the token held by the Android native bridge.
      native.setSession(API_URL || location.origin, null);
      return;
    }
    connectWs();
    // A sandbox role must never be linked to the device's production push token.
    if (sessionStorage.getItem('traksos.sandboxMode') === '1') return;
    native.setSession(API_URL || location.origin, getToken());
    native.registerPush((token) => post('/api/me/push-token', { provider: 'rustore', token }));
  }, [ready, me?.id, profileUnverified]); // eslint-disable-line
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => onEvent((e) => {
    if (e.type === 'verification') { toast(e.decision === 'approved' ? 'Проверка пройдена — выходите на линию' : 'Проверка не пройдена'); reload(); }
    // Админ поменял цену, бонусы или баланс — профиль обновляется сам, без перезагрузки
    if (e.type === 'pricing' || e.type === 'balance' || e.type === 'line_status' || e.type === 'performer_availability_changed' || e.type === 'rating_changed' || e.type === 'connection_restored') reload();
    if (e.type === 'order' && e.status === 'accepted' && modeRef.current !== 'performer' && !location.hash.startsWith('#/work')) toast('Исполнитель найден');
  }), [reload, toast]);

  if (!ready || browserRevision === 'checking') {
    // The native launcher retains its own artwork; do not make a second
    // website-style splash in an installed app. No account data before either check.
    if(native.isApp)return <div className="traksos-start-loading" role="status" aria-label="Проверка версии интерфейса">
      <span className="traksos-start-loading-line" aria-hidden="true" />
    </div>;
    return <WebsiteStart status={browserRevision==='checking'?'Проверяем версию сайта…':'Проверяем вход…'}/>;
  }
  if (browserRevision === 'unverified') return <WebsiteStart title="Версия интерфейса не проверена"
    status="Сервер пока недоступен. Повторите проверку, чтобы не смешивать данные разных версий.">
    <button ref={revisionRetryButton} className="btn traksos-start-action" onClick={()=>{restoreRevisionRetryFocus.current=true;setBrowserRevision('checking');setRevisionRetry(n=>n+1);}}>Повторить проверку версии</button>
  </WebsiteStart>;
  if (browserRevision === 'stale') return <WebsiteStart title="На сайте вышла новая версия">
    <p className="traksos-web-start-copy">Этот браузер сохранил предыдущую сборку. Чтобы не открыть старый интерфейс
      и не смешать данные разных версий, текущий экран заблокирован.</p>
    <button className="btn traksos-start-action" type="button" aria-disabled={revisionUpdating} onClick={async () => {
      // A focused button stays in the tab order during retry.
      if(revisionUpdateInFlight.current)return;
      revisionUpdateInFlight.current=true;
      setRevisionUpdating(true);setRevisionUpdateError('');
      const abort=new AbortController();const timeout=setTimeout(()=>abort.abort(),6000);
      try {
        const health=await fetch('/api/health',{cache:'no-store',signal:abort.signal});
        if(!health.ok)throw Error('health');
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(reg => reg.update()));
        }
        if(!navigator.onLine)throw Error('offline');
        // Keep the previous static cache until the worker installs its replacement.
        location.reload();
      } catch {setRevisionUpdateError('Не удалось проверить обновление. Прежние файлы сохранены; повторите при восстановлении связи.');}
      finally{clearTimeout(timeout);revisionUpdateInFlight.current=false;setRevisionUpdating(false);}
    }}>{revisionUpdating?'Проверяем обновление…':'Загрузить актуальный интерфейс'}</button>
    {revisionUpdateError&&<p className="traksos-web-start-error" role="alert">{revisionUpdateError}</p>}
    <small className="traksos-web-start-build">Текущая сборка: {BROWSER_BUILD_REV.slice(0,12)}. Ничего из аккаунта не удалено.</small>
  </WebsiteStart>;
  if (profileUnverified && getToken()) return <main className="stack"><h1>Состояние профиля не подтверждено</h1><p role="status">Не удалось проверить текущую сессию и права доступа. Вход не сброшен. Рабочие данные скрыты до успешной проверки.</p><button className="btn" onClick={()=>void reload()}>Повторить проверку профиля</button></main>;
  // Handoff takes place on the separate sandbox origin. The ticket is not a
  // production login and never reaches normal application API endpoints.
  if (route[0] === 'sandbox-enter') return <SandboxEnter />;
  // Native debug builds allow owner review of actual Android widgets with synthetic data.
  // Release builds and browsers cannot enter this route; never grant a user session.
  if (route[0] === 'android-review' && native.isPreviewBuild && !me)
    return <AndroidDesignReview role={route[1]} />;

  if (!native.isApp && route.length === 1 && route[0] === 'shop-preview')
    return <Shell mode="client" selectedMode="client" me={null} reportOriginRef={reportOriginRef}><PublicShopBrowse /></Shell>;

  // Ссылка-приглашение: запоминаем код, вход — как обычно
  if (route[0] === 'r' && route[1]) { try { localStorage.setItem('traksos.ref', route[1].toUpperCase()); } catch { /* */ } }
  if (!me) {
    const unknownGuestRoot=!native.isApp && !!route[0] && !knownGuestWebRoots.has(route[0]);
    const guestShell=(
      <MeCtx.Provider value={{ me: null, reload, mode: 'client', setMode }}>
        <Shell mode="client" selectedMode="client" me={null} reportOriginRef={reportOriginRef}>{unknownGuestRoot ? <GuestNotFound key={route.join('/')} /> : (route[0] === 'admin' && route[1] === 'test-center') || route[0] === 'preview' ? <DemoPreviewGate roleId={route[0]==='admin' ? route[2] : undefined} /> : route[0] === 'offer' ? <OfferPage audience={route[1] ?? 'client'} /> : route[0] === 'privacy' ? <OfferPage audience="privacy" /> : route[0] === 'qr' && route[1] ? <QrJoin code={route[1]} /> : route[0] === 'rules' ? <Rules /> : route[0] === 'help' ? <Login key="guest-help-login" entry="login" /> : !native.isApp && route.length === 2 && route[0] === 'explore' && route[1] === 'tech' ? <PublicTechBase /> : route[0] === 'explore' ? <Login key={route.join('/')} entry="login" serviceContext={route[1]} mapStationId={route.length===3?route[2]:undefined} /> : route[0] === 'company' ? <GuestCompany /> : route[0] === 'offers' ? <GuestOffers /> : <>{route[0] === 'r' && <div className="banner good" style={{ margin: '12px 16px 0' }}><span>Вас пригласили в TrakSOS — после входа на счёт придут подарочные баллы.</span></div>}<Login key={route[0] ?? 'public'} entry={route[0] === 'login' ? 'login' : route[0] === 'register' ? 'register' : route[0] === 'join' ? 'join' : route[0] === 'reset' ? 'reset' : route[0] === 'activate' ? 'activate' : route[0] && route[0] !== 'r' ? 'login' : undefined} /></>}</Shell>
      </MeCtx.Provider>
    );
    // Keep one map instance across desktop/mobile; discard it on real navigation.
    return !native.isApp && (route.length===0 || route[0]==='r')
      ? <GuestPartnerMapScope key={route.join('/')}>{guestShell}</GuestPartnerMapScope>
      : guestShell;
  }

  const [a, b] = route;
  if (a === 'as') return null;
  const isPerformer = me.roles.some((r) => r === 'master' || r === 'tow');
  const isCustomer = me.roles.some((r) => r === 'client' || r === 'driver');
  const isAdmin = me.roles.includes('admin');
  const isModerator = me.roles.includes('moderator') || isAdmin;
  const isStaff = isModerator;
  const isService = me.roles.includes('service');
  const isInsurer = me.roles.includes('insurer');
  const isInspection = me.roles.includes('inspection_operator');
  const isCourier = me.roles.includes('courier');
  // A saved/forced mode must never expose navigation for a role the account lacks.
  const fallback: Mode = fallbackCabinetMode(me.roles);
  const permitted = canOpenCabinetMode(me.roles,mode);
  const allowedMode: Mode = permitted ? mode : fallback;
  const effMode: Mode = a === 'work' && isPerformer ? 'performer'
    : a === 'admin' && isAdmin ? 'admin' : a === 'moderation' && isModerator ? 'moderator'
    : a === 'base' && isService ? 'service' : a === 'insurance' && isInsurer ? 'insurer' : a === 'inspections' && (isInspection||isInsurer) ? 'inspection'
    : a === 'courier' && isCourier ? 'courier' : allowedMode;

  const desktopRole: ApprovedPCRole = effMode === 'client' ? (me.owner_id || me.roles.includes('driver') ? 'driver' : 'owner')
    : effMode === 'performer' ? (me.performer?.kind === 'tow' ? 'tow' : 'master')
    : effMode === 'service' ? 'service' : effMode === 'insurer' ? 'insurer' : effMode === 'inspection' ? 'inspection'
    : effMode === 'courier' ? 'courier' : effMode === 'moderator' ? 'moderator' : 'admin';
  let screen;
  switch (a) {
    case undefined: screen = effMode === 'performer' && (!me.performer || me.performer.kind === 'ecu')
      ? (me.performer?.kind === 'ecu' ? <Work /> : <PerformerHub />)
      : <ApprovedPcDesk role={desktopRole} fallback={effMode === 'courier' ? <CourierDesk /> : effMode === 'insurer' ? <InsurerCabinet /> : effMode === 'inspection' ? <InsurerCabinet inspectionOnly /> : effMode === 'service' ? <BaseHome /> : effMode === 'performer' ? <Work /> : effMode === 'admin' && isAdmin ? <Admin /> : effMode === 'moderator' && isModerator ? <ModeratorDesk /> : <Home />} />; break;
    case 'login': screen = <UnavailableRole label="Вы уже вошли в TrakSOS" />; break;
    case 'sos': screen = isCustomer ? <Sos /> : <main><div className="empty">Для вызова SOS нужен клиентский аккаунт</div></main>; break;
    case 'new': screen = !isCustomer ? <main><div className="empty">Для заказа нужен клиентский аккаунт</div></main> : b === 'ecu' ? <main className="stack"><h1>Ремонт электронных блоков ЭБУ</h1><p>Специалист принимает блок в стационарной мастерской. Передайте техническое заключение из ранее оформленной консультации или выездной заявки: это бесплатно, и диагностика согласуется отдельно.</p><a className="btn" href="#/orders">Открыть мои заявки и заключения</a><a className="btn ghost" href="#/new/consult">Нет заключения — перейти к консультации</a><span className="note">Новая платная заявка автоматически не создаётся.</span></main> : b === 'consult' ? <Consult /> : <NewOrder service={b ?? 'electric'} />; break;
    case 'order': screen = effMode === 'performer' && isPerformer && b
      ? <PerformerOrderWindow id={b} initialTab={(['order','client','finance','chat','history','vehicle'].includes(route[2] ?? '') ? route[2] as 'order'|'client'|'finance'|'chat'|'history'|'vehicle' : 'order')} />
      : <Order id={b} />; break;
    case 'ecu-handoff': screen = <EcuHandoffPage id={b??''} />; break;
    case 'warranty': screen = <WarrantyClaimPage key={me.id+':'+(b??'')} id={b??''}/>; break;
    case 'orders': screen = isCustomer ? <Orders as="client" clientTab={b==='history'?'hist':b==='masters'?'my':b==='blacklist'?'black':'now'} calendarDate={b==='calendar' ? (route[2]??'') : undefined} calendarPeriod={route[3]==='day'?'day':'week'} /> : <main><div className="empty">Нет доступа к клиентским заявкам</div></main>; break;
    case 'garage': screen = isCustomer ? <Garage focusVehicleId={b} /> : <main><div className="empty">Нет доступа к гаражу</div></main>; break;
    case 'profile': screen = <Profile tourSettings={<FirstRoleTourSettings />} />; break;
    case 'mini-diagnostic': screen = <MiniCabinet key={me.id+':'+(b??'')} initialVehicleId={b??''} />; break;
    case 'menu': screen = <main className="tr-mobile-menu-route" />; break;
    case 'invite': screen = <Invite />; break;
    case 'r': screen = <Invite />; break;
    case 'work':
      if (!isPerformer) {
        // A station owner may add the mobile-master workplace using the
        // existing real performer onboarding; no fake ninth UI shell.
        screen = isService && (b === 'profile' || b === 'me')
          ? <PerformerHub /> : <UnavailableRole label="Кабинет выездного мастера недоступен" />;
        break;
      }
      if (b === 'me' && route[2] === 'work-templates') {
        screen = me.roles.includes('master') && me.performer?.kind === 'master' && 'masterWorkTemplatesEnabled' in me && me.masterWorkTemplatesEnabled === true
          ? <main className="performer-workspace stack"><a className="note" href="#/work/me">← Профиль</a><MasterWorkTemplates /></main>
          : <UnavailableRole label="Личные шаблоны работ пока недоступны" />;
        break;
      }
      screen = !me.performer || b === 'profile' || (b === 'me' && !route[2]) ? <PerformerHub />
        : b === 'me' ? ({ about: <AboutSection />, phone: <PhoneSection />, schedule: <ScheduleSection />, cars: <CarsSection />, tax: <TaxSection />, money: <MoneySection />, level: <LevelSection /> } as Record<string, JSX.Element>)[route[2]] ?? <PerformerHub />
        : b === 'filter' ? <FilterSection /> : b === 'jobs' ? <Orders as="performer" calendarDate={route[2]==='calendar' ? (route[3]??'') : undefined} calendarPeriod={route[4]==='day'?'day':'week'} /> : b === 'chats' ? <AndroidMasterChats /> : b === 'docs' ? <Documents /> : me.performer?.kind === 'ecu' ? <Work /> : <ApprovedPcDesk role={me.performer?.kind === 'tow' ? 'tow' : 'master'} fallback={<Work />} />;
      break;
    case 'base': screen = !isService
      ? (isPerformer && b === 'me' ? <BaseSetup /> : <UnavailableRole label="Кабинет СТО недоступен" />)
      : b === 'car' && route[2] ? <BaseCar id={route[2]} /> : b === 'me' ? <BaseSetup /> : b === 'money' ? <BaseMoney /> : b === 'inbox' ? <BaseHome key="inbox" initialTab="req" /> : <ApprovedPcDesk role="service" fallback={<BaseHome />} />; break;
    case 'services': screen = b && route[2] === 'public-map'
      ? isCustomer && guestMapStationChoice(b) ? <PublicMapStation id={b} /> : <UnavailableRole label="Выбор СТО недоступен" />
      : b && route[2] === 'book' ? <BookForm id={b} /> : b ? <CenterPage id={b} /> : <ServicesList />; break;
    case 'booking': screen = <BookingPage id={b} />; break;
    case 'platform-staff': screen = 'platformStaffPilotEnabled' in me && me.platformStaffPilotEnabled===true ? <PlatformStaffPilot accountId={me.id}/> : <UnavailableRole label="Нет доступа к рабочему кабинету TrakSOS" />; break;
    case 'fleet-staff': screen = isCustomer && 'fleetStaffPilotEnabled' in me && me.fleetStaffPilotEnabled===true ? <FleetStaffPilot accountId={me.id} /> : <UnavailableRole label="Нет доступа к рабочему кабинету автопарка" />; break;
    case 'fleet': screen = isCustomer && !me.owner_id && !me.roles.includes('driver') ? <Fleet /> : <main><div className="empty">Парком управляет владелец</div></main>; break;
    case 'inspections': screen = (isInspection || isInsurer) ? (b ? <InsurerCabinet inspectionOnly /> : <ApprovedPcDesk role="inspection" fallback={<InsurerCabinet inspectionOnly />} />) : <main><div className="empty">Нет прав оператора техосмотра</div></main>; break;
    case 'courier': screen = !isCourier
      ? <main><div className="empty">Кабинет курьера доступен только назначенному курьеру.</div></main>
      : b === 'jobs' && route[2]
        ? <CourierDelivery id={route[2]} />
        : b === 'jobs' ? <CourierDesk section="jobs" /> : b === 'chat' ? <CourierDesk section="chat" /> : <ApprovedPcDesk role="courier" fallback={<CourierDesk />} />; break;
    case 'insurance': screen = b === 'request'
      ? (route[2] === 'new' ? (isCustomer && effMode === 'client' ? <InsuranceApplication vehicleId={route[3]??''} /> : <UnavailableRole label="Оформление страховой заявки доступно только клиенту" />) : <InsuranceThread requestId={route[2]??''} />)
      : isInsurer
        ? b === 'chats' ? <InsurerChats />
          : b === 'requests' ? <InsurerCabinet />
          : <ApprovedPcDesk role="insurer" fallback={<InsurerCabinet />} />
        : <main><div className="empty">Нет доступа к кабинету страховщика</div></main>; break;
    case 'help': screen = b === 'case' && route[2] ? <ScenarioLesson id={route[2]} /> : <Help />; break;
    case 'economics': screen = <EconomicsPage />; break;
    case 'learn': screen = <PlatformIntro />; break;
    case 'trakbot': screen = <TrakBotChat inbox={inbox} />; break;
    case 'air': screen = <DriverAir />; break;
    case 'techbase': screen = (b === 'master'
      ? me.roles.some(r => ['master','service','admin','moderator'].includes(r))
      : me.roles.some(r => ['client','driver','master','tow','service','admin','moderator'].includes(r)))
      ? route[2]==='material'
        ? <TechMaterialVersion key={JSON.stringify([me.id,getToken(),b,route[3],route[4]])}
            audience={b === 'master' ? 'master' : 'driver'} id={route[3]} version={route[4]} />
        : <TechBase key={b + ':' + (route[2] ?? '')} audience={b === 'master' ? 'master' : 'driver'} initialVehicleId={route[2]} />
      : <main><div className="empty">Нет доступа к этому разделу ТехБазы</div></main>; break;
    case 'tech': screen = b === 'codes' ? <TechCodes /> : b === 'cases' ? <RepairCases /> : b === 'review' && isAdmin ? <TechnicalCasesReview /> : <Help />; break;
    case 'training': screen = <Training chapter={b} />; break;
    case 'practice': screen = <TrainingPractice chapter={b} />; break;
    case 'pricing-lab': screen = isAdmin ? <PricingLaboratory /> : <main><div className="empty">Нет доступа</div></main>; break;
    case 'rules': screen = <Rules />; break;
    case 'shop-notice': screen = isCourier ? <CourierNoticeOrder key={me.id+':'+b} shopOrderId={b??''}/>
      : isAdmin ? <main className="stack"><h1>Уведомление магазина</h1><p>Откройте реестр заказов магазина. Прямой вход в отдельную административную карточку пока недоступен.</p><a className="btn" href="#/admin/section/shop">Открыть управление магазином</a></main>
      : (isCustomer||isPerformer||isService) ? <ShopNoticeOrder key={me.id+':'+b} orderId={b??''}/>
      : <UnavailableRole label="Заказ магазина недоступен текущему кабинету"/>; break;
    case 'shop': screen = ((effMode === 'client' && isCustomer) || (effMode === 'performer' && isPerformer) || (effMode === 'service' && isService))
      ? (b === 'cart' ? <ShopCart /> : b === 'history' ? <ShopHistory vehicleId={route[2]} /> :
        <Shop key={me.id+':'+getSessionEpoch()+':shop'} renderPartsAssistant={effMode==='client'&&isCustomer&&(!b||b==='parts')
          ?(vehicle,key)=><TrakBotParts key={key} surface="shop" vehicle={vehicle}/>:undefined}/>)
      : <main><div className="empty">Магазин доступен в клиентском кабинете или кабинете исполнителя.</div></main>; break;
    case 'privacy': screen = <Privacy />; break;
    case 'qr': screen = <QrJoin code={b} />; break;
    case 'appeal': screen = <Appeal />; break;
    case 'reviews': screen = <MyReviews />; break;
    case 'admin': screen = !isStaff ? <UnavailableRole label="Нет доступа к администрированию" /> : b === 'case' && route[2] ? <ModCase id={route[2]} /> : !isAdmin ? <ModeratorDesk /> : b === 'mini-research' ? <MiniResearchAdmin /> : b === 'test-center' ? <AdminTestCenter roleId={route[2]} fullFidelity /> : b === 'user' && route[2] ? <AdminUser id={route[2]} /> : b === undefined ? <ApprovedPcDesk role="admin" fallback={<Admin />} /> : <Admin key={b === 'section' ? route[2] : 'summary'} initialSection={b === 'section' ? route[2] : undefined} />; break;
    case 'moderation': screen = isModerator ? (b === 'verify' || b === 'support' || b === 'flagged' || b === 'cases' ? <ModeratorDesk initialTab={b === 'verify' ? 'verify' : b === 'support' ? 'support' : b === 'flagged' ? 'flagged' : 'cases'} /> : <ApprovedPcDesk role="moderator" fallback={<ModeratorDesk />} />) : <UnavailableRole label="Нет доступа к модерации" />; break;
    case 'offer': screen = <OfferPage audience={b ?? 'client'} />; break;
    case 'support': screen = b === 'new' ? <SupportNew /> : b ? <SupportThread id={b} /> : <SupportList />; break;
    case 'notifications': screen = <Notifications />; break;
    default: screen = <main><div className="empty">Такой страницы нет</div></main>;
  }

  return (
    <MeCtx.Provider value={{ me, reload, mode: effMode, setMode }}>
      <PerformerGpsProvider routeSection={a}>
      <ScreenErrorBoundary key={(a==='new' && isCustomer ? standaloneMasterFormFamily(b??'electric',location.hash) : null) ?? route.join('/')}>
        <Shell mode={effMode} selectedMode={allowedMode} me={me} inbox={inbox} reportOriginRef={reportOriginRef}>{effMode==='client'&&isFirstRoleTourCustomer(me.roles)&&firstRoleTourRequiredHere(firstTourPending,a)?<main><FirstRoleTour /></main>:<>
          {screen}
          {!isStaff && !b && <FeedbackPrompt key={me.id + ':' + a} page={a} />}
        </>}</Shell>
        {!(a === 'admin' && b === 'test-center' && isAdmin) && <IncomingCall />}
        {!(a === 'admin' && b === 'test-center' && isAdmin) && <OfferGate />}
      </ScreenErrorBoundary>
      </PerformerGpsProvider>
    </MeCtx.Provider>
  );
}

function Shell({ mode, selectedMode, me, children, reportOriginRef, inbox={count:0,delivered:false} }: { mode: Mode; selectedMode: Mode; me: Me | null; inbox?:{count:number;delivered:boolean}; children: React.ReactNode; reportOriginRef: {current:ReportOriginMemory|null} }) {
  const route = useRoute();
  const platformStaffLink=usePlatformStaffLink(me && 'platformStaffPilotEnabled' in me && me.platformStaffPilotEnabled===true ? me.id : null);
  const fleetStaffLink = useFleetStaffLink(me && 'fleetStaffPilotEnabled' in me && me.fleetStaffPilotEnabled===true && me.roles.some(r=>r==='client'||r==='driver') ? me.id : null);
  // The approved 618 phone shell keeps tips under Menu, not as a second top banner.
  const mobileShell = useMobileWorkspace();
  const [openGuestGroup, setOpenGuestGroup] = useState<string | null>(null);
  const [mobileCatalogOpen, setMobileCatalogOpen] = useState(false);
  // Desktop guest home owns its approved header, never mount the legacy one simultaneously.
  const [standaloneDesktopHome, setStandaloneDesktopHome] = useState(() => !native.isApp && window.matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    if (native.isApp) return;
    const media = window.matchMedia('(min-width: 900px)');
    const sync = () => setStandaloneDesktopHome(media.matches);
    media.addEventListener('change', sync);
    sync();
    return () => media.removeEventListener('change', sync);
  }, []);
  const showRoleTourMenu = useRoleTourMenuVisible(me?.id);
  const isAuthEntry = !me && ['login', 'register', 'join', 'reset', 'activate'].includes(route[0] ?? '');
  const isGuestServiceLogin = !me && !native.isApp && route[0] === 'explore' && !(route.length === 2 && route[1] === 'tech');
  // One coherent public menu. The full catalogue, fees and learning remain
  // accessible after login instead of exposing legacy guest detail screens.
  const guestServiceLinks = [
    {title:'Выездной мастер', href:'#/explore/van'},
    {title:'Эвакуация', href:'#/explore/tow'},
    {title:'СТО и ремонт', href:'#/explore/sto'},
    {title:'Специалисты ЭБУ', href:'#/explore/ecu'},
    {title:guestTechBase.title, href:'#'+guestTechBase.route},
    {title:'Консультация', href:'#/explore/consult'},
    {title:'Запчасти', href:'#/explore/parts'},
    {title:'Страхование', href:'#/explore/insurance'},
  ];
  const guestNavGroups: { title: string; links: { title: string; href: string }[] }[] = [
    { title: 'О платформе', links: [{ title: 'О нас', href: '#/company' }] },
    { title: 'Сервисы', links: guestServiceLinks },
    { title: 'Сообщество', links: [
      { title: 'Эфир', href: '#/explore/air' },
      { title: 'Клуб TrakSOS', href: '#/explore/club' },
    ] },
    { title: 'Партнёрам', links: [{ title: 'Хотим работать', href: '#/join' }] },
  ];
  useEffect(() => {
    setOpenGuestGroup(null);
    setMobileCatalogOpen(false);
  }, [route.join('/')]);
  useEffect(() => {
    if (!openGuestGroup) return;
    const outside = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.('.guest-site-nav .guest-nav-group'))
        setOpenGuestGroup(null);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [openGuestGroup]);
  // Guest demo is deliberately isolated from the public registration shell.
  // This preserves the one-time PIN flow and never grants an admin session.
  const isOperatorDemo = !me && (route[0] === 'preview' ||
    (route[0] === 'admin' && route[1] === 'test-center'));
  if (isOperatorDemo) return (
    <div className="app operator-demo-app">
      <header className="top">
        <span className="logo tr-approved-brand-logo"><img src={APPROVED_VISUALS.logo} width="220" height="37" alt="TrakSOS" /></span>
        <span className="operator-demo-badge">ТЕСТОВЫЙ РЕЖИМ</span>
      </header>
      <div className="operator-demo-content" style={{width:'100%', maxWidth:1440, margin:'0 auto'}}>
        {children}
      </div>
    </div>
  );
  const here = '/'+route.join('/');
  const hasHybridSwitch = !!me && hybridCabinetChoices(me.roles,me.performer?.kind).some(choice=>choice.mode===mode);
  const shellHref=(href:string)=>'#'+href;
  // На телефоне оставляем только рабочие действия. Все прежние маршруты
  // сохраняются через меню; компьютерная боковая навигация остаётся полной.
  const tabs: [string, string, string][] = !me ? [] : mode === 'courier'
    ? [['/courier','⌂','Главная'], ['/courier/jobs','☷','Доставки'], ['/support','?','Поддержка']]
    : mode === 'performer'
    ? (me.performer?.kind==='ecu'? [['/work','⌂','Передачи ЭБУ'], ['/work/me','◉','Профиль'], ['/support','?','Поддержка']] : [['/work', '⌂', 'Главная'], ['/work/jobs', '☷', 'Заявки'], ['/work/me/schedule', '▦', 'График'], ['/profile', '◉', 'Профиль']])
    : mode === 'service'
      ? [['/base', '▤', 'Рембаза'], ['/support', '?', 'Связь'], ['/shop', '🛍', 'Магазин']]
    : mode === 'inspection'
      ? [['/inspections', '▣', 'Техосмотры'], ['/profile', '◉', 'Аккаунт']]
    : mode === 'insurer'
      ? [['/insurance', '▣', 'Рабочий стол'], ['/profile', '◉', 'Аккаунт']]
    : mode === 'moderator'
      ? [['/moderation', '▦', 'Рабочий стол'], ['/moderation/verify', '⚑', 'Проверки'], ['/moderation/support', '?', 'Очередь поддержки']]
    : mode === 'admin'
      ? [['/admin', '▦', 'Рабочий стол'], ['/admin/section/orders', '☰', 'Заявки'], ['/admin/section/support', '?', 'Обращения']]
      : [['/', '⌂', 'Главная'], ['/orders', '☷', 'Заявки'], ['/sos', '✚', 'Помощь'], ['/shop', '⚙', 'Запчасти'], ['/profile', '◉', 'Профиль']];
  // Mobile tabs only contain real role-dependent routes; extra tools remain in the menu.
  const mobileTabs: [string, string, string][] = !me ? [] : mode === 'courier'
    ? [['/courier','⌂','Главная'], ['/courier/jobs','clipboard','Доставки'], ['/support','?','Поддержка'], ['/menu','menu','Меню']]
    : mode === 'client'
    ? [['/', '⌂', 'Главная'], ['/orders', 'clipboard', 'Заявки'], ['/air', '◌', 'Эфир'], ['/garage', 'truck', 'Техника'], ['/menu', 'menu', 'Меню']]
    : mode === 'performer'
      ? (me.performer?.kind==='ecu'?[['/work','⌂','Передачи ЭБУ'], ['/support','?','Поддержка'], ['/menu','menu','Меню']]:[['/work', '⌂', 'Главная'], ['/work/jobs', 'clipboard', 'Заявки'], ['/work/chats', 'chat', 'Чат'], ['/menu', 'menu', 'Меню']])
    : mode === 'service'
      ? [['/base', '⌂', 'Главная'], ['/base/inbox', 'clipboard', 'Заявки'], ['/shop', '🛍', 'Магазин'], ['/base/money', '₽', 'Финансы'], ['/menu', 'menu', 'Меню']]
    : mode === 'insurer'
      ? [['/insurance', '⌂', 'Главная'], ['/insurance/requests', 'clipboard', 'Заявки'], ['/insurance/chats', 'chat', 'Чат'], ['/menu', 'menu', 'Меню']]
    : mode === 'inspection'
      ? [['/inspections', '▣', 'Техосмотр'], ['/menu', 'menu', 'Меню']]
    : mode === 'moderator'
      ? [['/moderation', '⌂', 'Главная'], ['/moderation/support', '?', 'Очередь поддержки'], ['/menu', 'menu', 'Меню']]
    : [['/admin', '⌂', 'Главная'], ['/admin/section/orders', 'clipboard', 'Заявки'],
       ['/admin/section/people', '▤', 'Пользователи'], ['/menu', 'menu', 'Меню']];
  // A nested route must highlight one real mobile tab, never both its parent
  // and its child (for example /courier and /courier/jobs).
  const activeMobileTabHref = mobileTabs
    .filter(([href]) => here === href ||
      (href !== '/' && here.startsWith(href + '/')))
    .sort((a,b) => b[0].length - a[0].length)[0]?.[0];
  // Desktop primary navigation follows the same deepest-match rule.
  const isDesktopPrimaryActive = (href: string, links: readonly (readonly string[])[]) =>
    (here === href || (href !== '/' && here.startsWith(href + '/'))) &&
    !links.some(([other]) => other !== href && other.length > href.length &&
      (here === other || here.startsWith(other + '/')));
  // Все дополнительные функции доступны в шапке, даже когда они не в нижних вкладках.
  // Не показываем чужие роли и не создаём несуществующие страницы.
  const accountLinks: [string, string][] = mode === 'courier'
    ? [['/courier','Рабочий стол курьера'], ['/courier/jobs','Мои доставки'], ['/invite','Пригласить в TrakSOS'], ['/support','Обращения в поддержку'], ['/profile','Профиль и настройки']]
    : mode === 'performer'
    ? (me?.performer?.kind==='ecu' ? [['/work','Передачи ЭБУ и переговоры'], ['/work/me','Профиль специалиста'], ['/work/docs','Проверка и документы'], ['/work/me/money','Финансы и выплаты'], ['/support','Поддержка'], ['/profile','Аккаунт']] : [...(me?.roles.includes('service') ? [['/base', 'Моя СТО — стационарный ремонт']] as [string, string][] : []),
       ['/work/me', 'Профиль исполнителя'], ['/work/me/about', 'Личные сведения'],
       ['/work/me/phone', 'Телефон и вход'], ['/work/me/cars', 'Автомобили'],
       ['/work/me/schedule', 'График работы'], ['/work/filter', 'Фильтры заявок'],
       ['/work/me/money', 'Финансы и выплаты'], ['/work/me/tax', 'Налоговый статус'],
       ['/work/me/level', 'Рейтинг и уровень'], ['/work/docs', 'Проверка и документы'],
       ['/reviews', 'Отзывы'], ['/invite', 'Пригласить партнёра'],
       ['/work/jobs', 'История заявок'], ['/shop', 'Магазин запчастей'], ['/profile', 'Аккаунт']])
    : mode === 'service'
      ? [...(me?.roles.some(r => r === 'master' || r === 'tow') ? [['/work', 'Выездной мастер — заявки']] as [string, string][] : []),
         ['/base', 'Заявки и история ремонтов'], ['/base/me', 'Карточка СТО'],
         ['/base/money', 'Финансы'], ['/shop', 'Магазин запчастей'], ['/profile', 'Аккаунт'],
         ['/invite', 'Пригласить партнёра']]
    : mode === 'inspection'
      ? [['/inspections', 'Кабинет техосмотра'], ['/invite', 'Пригласить в TrakSOS'], ['/profile', 'Аккаунт']]
    : mode === 'insurer'
      ? [['/insurance', 'Кабинет страхового партнёра'], ['/invite', 'Пригласить партнёра'], ['/profile', 'Аккаунт']]
    : mode === 'moderator'
      ? [['/moderation', 'Очередь модерации'], ['/moderation/verify', 'Проверка мастеров'], ['/moderation/support', 'Очередь поддержки'], ['/invite', 'Пригласить в TrakSOS'], ['/support', 'Моя поддержка'], ['/profile', 'Аккаунт']]
    : mode === 'admin'
      ? [['/admin/section/queue', 'Модерация — очередь'],
         ['/admin', 'Административная сводка'],
         ['/admin/section/orders', 'Все заявки'],
         ['/admin/section/search', 'Поиск людей и заявок'],
         ['/admin/section/registry', 'Единая база клиентов и партнёров'],
         ['/admin/section/people', 'Пользователи'],
         ['/admin/section/access', 'Регистрация и доступы'],
         ...(platformStaffLink ? [['/platform-staff','Сотрудники TrakSOS']] as [string,string][] : []),
         ['/admin/section/verify', 'Проверка исполнителей'],
         ['/admin/section/bases', 'СТО и рембазы'],
         ['/admin/section/payments', 'Деньги и выплаты'],
         ['/admin/section/stats', 'Статистика'],
         ['/admin/section/demand', 'Проблемные и невыполненные заявки'],
         ['/admin/section/announcements', 'Объявления и акции комиссии'],
         ['/admin/section/support', 'Обращения'],
         ['/admin/section/dispatch', 'Распределение заявок'],
         ['/admin/section/offers', 'Оферты площадки'],
         ['/admin/section/flagged', 'Подозрительные действия'],
         ['/admin/section/settings', 'Настройки площадки'],
         ['/invite', 'Пригласить в TrakSOS'],
         ['/admin/mini-research', 'Mini Diagnostic — журнал исследований'],
         ['/pricing-lab', 'Калькулятор прибыльности · проект'],
         ['/profile', 'Аккаунт']]
    : [['/air', 'Эфир водителей'], ['/orders/history', 'История заявок'], ['/garage', 'Мой гараж'],
       ...(!me?.owner_id && !me?.roles.includes('driver') ? [['/fleet', 'Мой автопарк']] as [string,string][] : []),
       ...(fleetStaffLink ? [['/fleet-staff', 'Рабочее пространство автопарка']] as [string,string][] : []),
       ...(platformStaffLink ? [['/platform-staff','Рабочий кабинет TrakSOS']] as [string,string][] : []),
       ['/services', 'СТО и запись'],
       ['/reviews', 'Мои отзывы'], ['/invite', 'Пригласить друга'],
       ['/shop', 'Магазин запчастей'], ['/profile', 'Профиль и настройки']];
  // A route may temporarily select another permitted cabinet (e.g. moderation
  // for a master). Opening Menu returns to the selected cabinet. Scope the
  // coarse source label to that selection, not the route-derived mode.
  const reportToken=getToken();
  const reportOrigin=route[0]==='menu'&&me&&reportToken&&reportOriginRef.current?.account===me.id&&
    reportOriginRef.current.selectedMode===selectedMode&&reportOriginRef.current.token===reportToken
    ? reportOriginRef.current.origin : classifyDiagnosticOrigin(route,mode,me?.performer?.kind,me?.roles);
  useLayoutEffect(()=>{
    if(!me||!reportToken){reportOriginRef.current=null;return;}
    if(route[0]!=='menu')reportOriginRef.current={account:me.id,selectedMode,token:reportToken,origin:reportOrigin};
    else if(reportOriginRef.current?.account!==me.id||reportOriginRef.current?.selectedMode!==selectedMode||reportOriginRef.current?.token!==reportToken)reportOriginRef.current=null;
  },[me?.id,selectedMode,route[0],reportOrigin,reportToken,reportOriginRef]);
  const helpLinks: [string, string][] = [
    ...(me ? [['/support/new'+diagnosticOriginQuery(reportOrigin),'Сообщить о проблеме'] as [string,string]] : []),
    ...(me?.roles.some(r => ['master','service','admin','moderator'].includes(r))
      ? [['/techbase/master','ТехБаза специалиста'] as [string,string]] : []),
    ...(me?.roles.some(r => ['client','driver','tow'].includes(r))
      ? [['/techbase/driver','ТехБаза водителя'] as [string,string]] : []),
    ...(me && (
      me.roles.some(r => r === 'admin' || r === 'moderator') ||
      (me.roles.some(r => r === 'client' || r === 'driver') &&
        !me.roles.some(r => ['master','tow','service','insurer','inspection_operator'].includes(r)))
    ) ? [['/air', 'Эфир водителей'] as [string,string]] : []),
    ['/support', 'Поддержка'], ['/notifications', 'Уведомления'],
    ['/mini-diagnostic', 'Mini Diagnostic — мои диагностики'],
    ['/learn', 'Знакомство с TrakSOS'], ['/training', 'Обучение по шагам'], ['/practice', 'Учебный тренажёр'], ['/help', 'Помощь и подсказки'],
    ['/economics', 'Комиссии, баллы и рефералы'], ['/trakbot', 'TrakBot · личный чат'], ['/rules', 'Правила площадки'],
    ['/offer/' + (mode === 'performer' || mode === 'service' ? 'performer' : mode === 'insurer' ? 'insurer' : mode === 'inspection' ? 'inspection' : mode === 'admin' || mode === 'moderator' ? 'privacy' : 'client'), mode === 'admin' || mode === 'moderator' ? 'Политика персональных данных' : mode === 'insurer' || mode === 'inspection' ? 'Договор партнёра' : 'Оферта'],
    ['/offer/privacy', 'Политика персональных данных'],
    ['/privacy', 'Мои персональные данные']];
  // Visible on Android secondary screens only; the owner-approved dashboard
  // composition is intentionally untouched. Titles come from authorized routes.
  const innerRole = mode === 'performer' && me?.performer?.kind === 'tow' ? 'tow' : mode;
  // Browser-only header must distinguish fleet owner and driver just as the approved dashboard does.
  const browserInnerRole = innerRole==='client'
    ? (me?.owner_id||me?.roles.includes('driver')?'driver':'owner') : innerRole;
  const shopSurface=route[0]==='shop'&&(!route[1]||['parts','traksos','cart'].includes(route[1]));
  const workspaceHref = mobileTabs[0]?.[0] || '/';
  const sectionPath = here.split('?')[0];
  const innerSection = !!me && native.isApp &&
    !['/',workspaceHref,'/menu'].includes(sectionPath);
  const scopedSectionNames: [string,string][] = [
    ...mobileTabs.map(([path,,name])=>[path,name] as [string,string]),
    ...accountLinks,...helpLinks
  ];
  const sectionLabel = route[0]==='offer'&&route[1]==='privacy'?'Политика персональных данных':scopedSectionNames
    .filter(([path])=>path !== '/' && (path === sectionPath || sectionPath.startsWith(path+'/')))
    .sort((a,b)=>b[0].length-a[0].length)[0]?.[1]
    || (sectionPath.startsWith('/order/') ? 'Карточка заявки' : 'Рабочий раздел');
  // This is browser-only secondary-route chrome; real role dashboards and
  // authenticated Android 618 desks keep their owner-approved appearance.
  const approvedInnerRoute = !!me && !native.isApp && route.length > 0 &&
    !['/','/work','/base','/insurance','/inspections','/courier','/moderation','/admin'].includes(sectionPath) &&
    !['menu','as','trakbot','android-review','preview'].includes(route[0] ?? '') &&
    !(route[0] === 'admin' && route[1] === 'test-center');
  // An approved desktop dashboard already contains its own TrakBot card.
  // Do not mount a second floating copy of the same helper over its actions.
  // Secondary pages and roles without the embedded card keep the dock.
  const approvedDeskHasTrakBot = !!me && !native.isApp && !mobileShell && (
    (route.length === 0 &&
      ['client','performer','service','insurer','inspection'].includes(mode) &&
      !(mode === 'performer' && (!me.performer || me.performer.kind === 'ecu'))) ||
    (mode === 'performer' && route[0] === 'work' && !route[1] &&
      !!me.performer && me.performer.kind !== 'ecu') ||
    (mode === 'service' && route[0] === 'base' && !route[1]) ||
    (mode === 'insurer' && route[0] === 'insurance' && !route[1]) ||
    (mode === 'inspection' && route[0] === 'inspections' && !route[1])
  );
  const performerHasInlineHelper=!!me&&!native.isApp&&mobileShell&&mode==='performer'&&
    (me.performer?.kind==='master'||me.performer?.kind==='tow')&&
    (route.length===0||(route[0]==='work'&&!route[1]));
  const inspectionHasInlineHelper=!!me&&!native.isApp&&mobileShell&&mode==='inspection'&&
    (route.length===0||(route[0]==='inspections'&&!route[1]));
  const stationHasInlineHelper=!!me&&me.roles.includes('service')&&mobileShell&&(
    (mode==='service'&&route.length===0)||(route[0]==='base'&&!route[1])
  );
  const menuGroups=groupCabinetMenu(accountLinks,helpLinks);
  const safeLogout = () => {
    if (me?.roles.some(r => r === 'master' || r === 'tow') &&
      !window.confirm('При выходе из аккаунта статус «На линии» отключится. Просто сверните приложение, если хотите продолжать получать заявки. Выйти?')) return;
    void logout();
  };
  if (!me && standaloneDesktopHome && (route.length === 0 || isAuthEntry || isGuestServiceLogin)) return (
    <div className="app guest-app guest-home guest-home-standalone">
      <NetworkStatus />
      <div className="desktop-layout"><div className="desktop-content">{children}</div></div>
      {/* The approved 617 artwork finishes above this *existing* legal footer.
          Keep sign-in dialogs modal: no tabbable footer behind their overlay. */}
      {route.length === 0 && <SiteFooter standalone />}
      {!isAuthEntry && <TrakBotDock authenticated={false} />}
    </div>
  );
  return (
    <div className={`app ${me ? "role-"+mode : (route.length === 0 ? "guest-app guest-home" : "guest-app")}${innerSection?" tr-native-inner-route":""}`}>
      <header className="top">
        {me ? <span className="logo tr-approved-brand-logo"><img src={APPROVED_VISUALS.logo} width="220" height="37" alt="TrakSOS" /></span>
          : <a href="#/" className="logo guest-approved-mark" aria-label="TrakSOS — главная">
              <img src={APPROVED_VISUALS.logo} width="220" height="37" alt="TrakSOS"/>
            </a>}
        {me && mode === 'client' && <nav className="track-top-shortcuts" aria-label="Быстрый доступ">
          <a href="#/">Главная</a><a href="#/orders">Заявки</a><a href="#/sos">Помощь в дороге</a><a href="#/shop">Запчасти</a>
        </nav>}
        {!me && <nav className="guest-site-nav" aria-label="Разделы TrakSOS">
          {guestNavGroups.map(group => (
            <details key={group.title} className="guest-nav-group" open={openGuestGroup === group.title}
              onMouseLeave={() => setOpenGuestGroup(null)}
              onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpenGuestGroup(null); }}
              onKeyDown={event => { if (event.key === 'Escape') { setOpenGuestGroup(null); (event.currentTarget.querySelector('summary') as HTMLElement | null)?.focus(); event.preventDefault(); } }}>
              <summary aria-expanded={openGuestGroup === group.title}
                onClick={event => { event.preventDefault(); setOpenGuestGroup(current => current === group.title ? null : group.title); }}>
                {group.title} <span aria-hidden="true">⌄</span>
              </summary>
              <div className="guest-nav-dropdown guest-nav-dropdown--all">
                {group.links.map(link => <a key={link.href} href={link.href} onClick={() => setOpenGuestGroup(null)}>{link.title}</a>)}
              </div>
            </details>
          ))}
          <a href="#/login">Поддержка</a>
        </nav>}
        {!me && !isAuthEntry && <details className="guest-mobile-catalog" open={mobileCatalogOpen}>
          <summary onClick={event => { event.preventDefault(); setMobileCatalogOpen(v => !v); }}>Возможности <span aria-hidden="true">⌄</span></summary>
          <nav aria-label="Возможности TrakSOS">
            {guestServiceLinks.map(item =>
              <a key={item.href} href={item.href} onClick={() => setMobileCatalogOpen(false)}>{item.title}</a>)}
            <a href="#/company" onClick={() => setMobileCatalogOpen(false)}>О платформе</a>
            <a href="#/join" onClick={() => setMobileCatalogOpen(false)}>Партнёрам</a>
            <a href="#/login" onClick={() => setMobileCatalogOpen(false)}>Поддержка</a>
          </nav>
        </details>}
        {!isAuthEntry && <SiteQuickSearch authenticated={!!me} />}
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          {me && <SandboxModeBadge />}
          {!me && native.isPreviewBuild && <a href="#/android-review/client" className="and19-review-entry" style={{color:'#ffad70',fontSize:12}}>Посмотреть кабинеты APK</a>}
          {!me && !isAuthEntry && !(native.isApp && route.length === 0) && <div className="guest-header-actions"><a href="#/login">Войти</a><a href="#/register" className="register">Зарегистрироваться</a></div>}
          {me && !hasHybridSwitch && mode === 'performer' && <span className="pill accent">исполнитель</span>}
          {me && !hasHybridSwitch && mode === 'admin' && <span className="pill accent">админ</span>}
          {me && !hasHybridSwitch && mode === 'moderator' && <span className="pill accent">модерация</span>}
          {me && !hasHybridSwitch && mode === 'insurer' && <span className="pill accent">страхование</span>}
          {me && !hasHybridSwitch && mode === 'service' && <span className="pill accent">рембаза</span>}
          {me && hasHybridSwitch && <HybridCabinetSwitch roles={me.roles} mode={mode} performerKind={me.performer?.kind}
            onChoose={next=>{location.hash='#/as/'+next;}} />}
          {me && !hasHybridSwitch && me.roles.includes('insurer') && me.roles.includes('inspection_operator') &&
            (mode === 'insurer' || mode === 'inspection') &&
            <nav className="cabinet-role-switch" aria-label="Рабочее направление партнёра">
              <a href="#/as/insurer" aria-label="Кабинет страхования"
                aria-current={mode === 'insurer' ? 'page' : undefined}>Страхование</a>
              <a href="#/as/inspection" aria-label="Кабинет техосмотра"
                aria-current={mode === 'inspection' ? 'page' : undefined}>Техосмотр</a>
            </nav>}
          {me && !hasHybridSwitch && me.roles.some(r => r === 'master' || r === 'tow') && me.roles.some(r => r === 'admin' || r === 'moderator') &&
            <nav className="cabinet-role-switch" aria-label="Режим кабинета">
              <a href="#/as/performer" aria-label="Выездной мастер" aria-current={mode === 'performer' ? 'page' : undefined}>Мастер</a>
              {me.roles.includes('admin')
                ? <a href="#/as/admin" aria-label="Администратор" aria-current={mode === 'admin' ? 'page' : undefined}>Админ</a>
                : <a href="#/as/moderator" aria-label="Модератор" aria-current={mode === 'moderator' ? 'page' : undefined}>Модер.</a>}
            </nav>}
          {me && <a href="#/help" className="bell" aria-label="Справка">?</a>}
          {me && <Bell n={inbox.count} />}
          {me && <AccountMenuDetails key={here}>
            <summary aria-label="Открыть меню кабинета"><span className="account-menu-desktop-glyph" aria-hidden="true">☰</span><span className="account-menu-desktop-label">Меню</span><span className="account-menu-mobile-glyph" aria-hidden="true"><NavGlyph glyph="◉" /></span></summary>
            <nav aria-label="Все разделы кабинета" className={native.isApp?undefined:"web-cabinet-menu"}>
              {native.isApp?([
                ['Мой кабинет',menuGroups.work],['Финансы',menuGroups.finance],['Аккаунт и настройки',menuGroups.settings],
                ['История',menuGroups.history],['Помощь',menuGroups.guidance],['Документы',menuGroups.documents]
              ] as const).map(([label,links])=>links.length>0&&<Fragment key={label}>
                <span className="account-menu-heading">{label}</span>
                {label==='Помощь'&&showRoleTourMenu&&<button type="button" className="account-menu-tour" onClick={e=>requestRoleTour(e.currentTarget)}>Показать, где какие кнопки</button>}
                {links.map(([href,text])=><a key={href} href={shellHref(href)}>{text}</a>)}
              </Fragment>):webCabinetMenuGroups(menuGroups,mode==='admin').map(group=><details key={group.key}
                name="traksos-web-cabinet-menu" className="web-cabinet-menu-group" data-group={group.key}
                onToggle={event=>{
                  // Keep only one group open, including browsers without the details name grouping.
                  const current=event.currentTarget;
                  if(!current.open)return;
                  current.parentElement?.querySelectorAll<HTMLDetailsElement>(':scope > details[open]').forEach(other=>{
                    if(other!==current)other.open=false;
                  });
                }}>
                <summary><span className="web-cabinet-menu-icon"><NavGlyph glyph={group.glyph}/></span>
                  <span>{group.label}</span><span className="web-cabinet-menu-arrow" aria-hidden="true">⌄</span>
                </summary>
                <div className="web-cabinet-menu-links">
                  {group.key==='guidance'&&showRoleTourMenu&&<button type="button" className="account-menu-tour" onClick={e=>requestRoleTour(e.currentTarget)}>Показать, где какие кнопки</button>}
                  {group.links.map(([href,text])=><a key={href} href={shellHref(href)} aria-current={here===href?'page':undefined}>{text}</a>)}
                </div>
              </details>)}
              {<button type="button" className="account-menu-logout" onClick={safeLogout}>Выйти из аккаунта</button>}
            </nav>
          </AccountMenuDetails>}
        </div>
      </header>
      <NetworkStatus />
      {me && !mobileShell && <ContextHelp page={route[0] ?? ''} />}
      <div className="desktop-layout">
        <aside className="desktop-sidebar" aria-label="Навигация по сайту">
          <div className="desktop-sidebar-title">{me ? 'Рабочий кабинет' : isAuthEntry ? 'TrakSOS · вход и документы' : 'TrakSOS · помощь в дороге'}</div>
          <nav className="desktop-nav">
            {me ? <>
              {(mode === 'client'
                ? [['/', '⌂', 'Главная'], ['/orders', '☷', 'Заявки'], ['/sos', '✚', 'Помощь в дороге'], ['/shop', '⚙', 'Запчасти'], ['/garage', '▣', 'Мой транспорт'], ['/insurance/request/new', '◇', 'Страхование'], ['/services', '▤', 'Грузовые СТО']]
                : mode === 'performer'
                  ? []
                  : mode === 'service'
                    ? [tabs[0], ['/base/inbox', 'clipboard', 'Входящие заявки'], ...tabs.slice(1), ['/base/money', '₽', 'Финансы'], ['/base/me', '⚙', 'Карточка'], ...(me.roles.some(r => r === 'master' || r === 'tow') ? [['/work', '⚡', 'Выездной мастер']] : []), ['/profile', '◉', 'Аккаунт']]
                    : mode === 'insurer'
                      ? [tabs[0], ['/insurance/requests', 'clipboard', 'Заявки'], ['/insurance/chats', 'chat', 'Чат'], ...tabs.slice(1)]
                      : mode === 'inspection'
                      ? tabs
                      : mode === 'moderator' ? [...tabs, ['/profile', '◉', 'Аккаунт']]
                      : [...tabs, ['/profile', '◉', 'Аккаунт']]).map(([href, ic, name], _index, links) => (
                <a key={href} href={shellHref(href)} className={`desktop-nav-link ${isDesktopPrimaryActive(href, links) ? 'active' : ''} ${href === '/sos' ? 'desktop-nav-sos' : ''}`}>
                  <span aria-hidden="true"><NavGlyph glyph={ic}/></span><span>{name}</span>
                </a>
              ))}
              {mode === 'performer' && <>
                {([
                  ['Рабочее место', [
                    ['/work','⌂','Рабочий стол'], ['/work/jobs','☷','Мои заявки и история'],
                    ['/work/me/schedule','▦','Календарь и график'], ['/work/filter','⚙','Настройки заявок']]],
                  ['Финансы', [
                    ['/work/me/money','₽','Начисления и выплаты']]],
                  ['Сообщения и помощь', [
                    ['/work/chats','chat','Чат'], ['/notifications','◉','Уведомления'], ['/support','?','Поддержка'],
                    ['/work/docs','◇','Документы и проверки'], ['/help','ⓘ','Подсказки']]],
                  ['Профиль и настройки', [
                    ['/work/me','▣','Мой профиль'], ['/work/me/phone','⚿','Вход и безопасность'],
                    ['/work/me/cars','⚙','Автомобили'], ['/work/me/tax','▤','Налоговый статус'],
                    ['/offer/performer','☷','Оферта'], ['/shop','▦','Запчасти']]]
                  ] as [string,[string,string,string][]][]).map(([group, links])=><div key={group}>
                  <div className="desktop-sidebar-title desktop-nav-section">{group}</div>
                  {links.map(([href,ic,name])=><a key={href} href={shellHref(href)}
                    className={`desktop-nav-link ${here===href?'active':''}`}>
                    <span aria-hidden="true"><NavGlyph glyph={ic}/></span><span>{name}</span>
                  </a>)}
                </div>)}
                {me.roles.includes('service') && <a className="desktop-nav-link" href="#/base">
                  <span aria-hidden="true"><NavGlyph glyph="▤"/></span><span>Моя СТО</span>
                </a>}
              </>}
              {mode === 'client' && <>
                <div className="desktop-sidebar-title desktop-nav-section">Мой кабинет</div>
                {([...(me && !me.owner_id && !me.roles.includes('driver') ? [['/fleet','▣','Мой парк']] as [string,string,string][] : []),['/air','☷','Эфир'],['/support','?','Поддержка'],['/profile','◉','Профиль']] as [string,string,string][]).map(([href, ic, name]) => (
                  <a key={href} href={shellHref(href)} className={`desktop-nav-link ${here === href || here.startsWith(href + '/') ? 'active' : ''}`}>
                    <span aria-hidden="true"><NavGlyph glyph={ic}/></span><span>{name}</span>
                  </a>
                ))}
              </>}
            </> : isAuthEntry ? <>
              <a className="desktop-nav-link" href="#/"><span aria-hidden="true"><NavGlyph glyph="⌂"/></span><span>Главная</span></a>
              <a className="desktop-nav-link" href="#/company"><span aria-hidden="true"><NavGlyph glyph="ⓘ"/></span><span>Компания</span></a>
              <a className="desktop-nav-link" href="#/offers"><span aria-hidden="true"><NavGlyph glyph="▤"/></span><span>Оферты</span></a>
              <a className="desktop-nav-link" href="#/offer/privacy"><span aria-hidden="true"><NavGlyph glyph="▣"/></span><span>Документы</span></a>
            </> : <>
              <a className="desktop-nav-link active" href="#/"><span aria-hidden="true"><NavGlyph glyph="⌂"/></span><span>Главная</span></a>
              <a className="desktop-nav-link" href="#/explore/van"><span aria-hidden="true"><NavGlyph glyph="⚒"/></span><span>Все услуги</span></a>
              <a className="desktop-nav-link" href="#/login"><span aria-hidden="true"><NavGlyph glyph="◉"/></span><span>Войти</span></a>
              <a className="desktop-nav-link" href="#/register"><span aria-hidden="true"><NavGlyph glyph="＋"/></span><span>Регистрация клиента</span></a>
              <a className="desktop-nav-link" href="#/join"><span aria-hidden="true"><NavGlyph glyph="▣"/></span><span>Для партнёров</span></a>
              <a className="desktop-nav-link" href="#/company"><span aria-hidden="true"><NavGlyph glyph="ⓘ"/></span><span>Компания</span></a>
              <a className="desktop-nav-link" href="#/offers"><span aria-hidden="true"><NavGlyph glyph="▤"/></span><span>Оферты</span></a>
              <a className="desktop-nav-link" href="#/offer/privacy"><span aria-hidden="true"><NavGlyph glyph="▣"/></span><span>Документы</span></a>
                        </>}
          </nav>
          {!me && <aside className="track-sidebar-app" aria-label="Мобильное приложение TrakSOS">
            <span className="track-sidebar-app-glow" aria-hidden="true" />
            <TrakAppPhone className="track-sidebar-app-phone"/>
            <span className="track-sidebar-app-copy">
              <b>TrakSOS в телефоне</b>
              <small>Заявки и связь с мастером в одном месте</small>
              <span className="track-sidebar-app-soon">Скоро в RuStore</span>
            </span>
          </aside>}
          <div className="desktop-sidebar-bottom"><strong>TRAKSOS 24/7</strong><span>Помощь грузовикам</span><small>Вся Россия · доступность по регионам</small></div>
        </aside>
        <div className={shopSurface?'desktop-content shop-shell':'desktop-content'}>
          {approvedInnerRoute && !shopSurface && <ApprovedInnerHero mode={browserInnerRole} route={route} title={sectionLabel}/>}
          {innerSection && <MobileSectionChrome title={sectionLabel} homeHref={workspaceHref} route={route} mode={innerRole}/>}
          {approvedInnerRoute && !shopSurface && <ApprovedInnerRail mode={browserInnerRole} route={route}/>} 
          {inspectionHasInlineHelper&&<div className="inspection-inline-helper-row">
            <button type="button" className="inspection-inline-helper" aria-label="Открыть TrakBot" aria-haspopup="dialog"
              onClick={e=>requestTrakBotOpen(e.currentTarget)} aria-description={inbox.count?`Непрочитанных уведомлений: ${inbox.count}`:undefined}>
              <TrakBotGuideMascot pose="idle" size="small" ambient/><span>TrakBot</span>{inbox.count>0&&<b className="trakbot-inline-unread" aria-hidden="true">{inbox.count>99?'99+':inbox.count}</b>}
            </button>
          </div>}
          {me && route[0] === 'menu'
            ? <MobileRoleMenu mode={mode} clientRole={browserInnerRole==='driver'?'driver':browserInnerRole==='owner'?'owner':'client'} quick={mobileTabs} account={accountLinks} help={helpLinks} onLogout={safeLogout} trakBotUnread={inbox.count} />
            : children}
          {/* Website legal/footer blocks belong to the browser, not beneath
              the signed-in Android app's persistent bottom menu. The same
              rules, offers and support are reachable through role Menu. */}
          {(!native.isApp || !me) && <SiteFooter />}
        </div>
      </div>
      {/* Public 618 already puts sign-in/registration on the first screen and
          services in the accessible “Возможности” menu. The old guest tabbar
          was an extra, unstyled block AFTER legal documents (purple links);
          it must not reappear below the footer. Authenticated role tabs
          remain below and are intentionally unchanged. */}
      {/* On Android the primary menu must remain reachable from every inner page. */}
      {mobileTabs.length > 0 && (
        <nav className="tabbar">
          {mobileTabs.map(([href, ic, name]) => (
            <a key={href} href={shellHref(href)} className={`${activeMobileTabHref === href ? 'on' : ''} ${href === '/sos' ? 'sosTab' : ''}`}>
              {href === '/sos' ? <><span className="ic"><NavGlyph glyph="✚" /></span>{name}</> : <><span className="ic"><NavGlyph glyph={ic} /></span>{name}</>}
            </a>
          ))}
        </nav>
      )}
      {/* 618.png has no overlapping floating robot. The same approved talking-truck
          TrakBot remains in Android Menu > TrakBot and on the desktop. */}
      {!native.isApp && !isAuthEntry && route[0] !== 'trakbot' && route[0] !== 'shop-preview' && mode !== 'moderator' && !approvedDeskHasTrakBot && !approvedInnerRoute && !stationHasInlineHelper && <TrakBotDock authenticated={!!me} inbox={inbox} showLauncher={!performerHasInlineHelper&&!inspectionHasInlineHelper} />}
      {me && <RoleTour page={route[0] ?? ''} />}
    </div>
  );
}

function NetworkStatus() {
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const yes = () => setOffline(false);
    const no = () => setOffline(true);
    const fromApi = (e: Event) => setOffline(!(e as CustomEvent<{online: boolean}>).detail.online);
    window.addEventListener('online', yes);
    window.addEventListener('offline', no);
    window.addEventListener('traksos-connection', fromApi);
    return () => {
      window.removeEventListener('online', yes);
      window.removeEventListener('offline', no);
      window.removeEventListener('traksos-connection', fromApi);
    };
  }, []);
  if (!offline) return null;
  return <div className="traksos-connection-banner" role="status">
    Нет подключения. Интерфейс доступен, но новые заявки, сообщения и изменения требуют интернета.
  </div>;
}

/** Подвал: реквизиты площадки (их заполняет админ в «Настройках»), ссылки на документы; плашка про cookie — один раз */
function SiteFooter({ standalone = false }: { standalone?: boolean } = {}) {
  const [l, setL] = useState<any>(null);
  const [cookieOk, setCookieOk] = useState(() => { try { return localStorage.getItem('traksos.cookie') === '1'; } catch { return true; } });
  useEffect(() => {
    // A one-time rejected promise previously cached an empty legal footer for
    // the entire SPA session. Re-read verified details after reconnect/return;
    // retain the last successful response if the next request is offline.
    let active = true;
    let lastRequest = 0;
    const refresh = () => {
      const request = ++lastRequest;
      void get('/api/legal').then(data => {
        if (active && request === lastRequest && data) setL(data);
      }).catch(() => { /* Keep verified details; retry on reconnect/visibility. */ });
    };
    const visible = () => { if (!document.hidden) refresh(); };
    refresh();
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  // Prevent a floating bot from covering a mandatory cookie notice on phones.
  useEffect(()=>{
    document.documentElement.classList.toggle('traksos-cookie-notice-open',!cookieOk);
    return ()=>document.documentElement.classList.remove('traksos-cookie-notice-open');
  },[cookieOk]);
  const req = l ? [l.entity, l.inn && `ИНН ${l.inn}`, l.ogrn && `ОГРН ${l.ogrn}`].filter(Boolean).join(' · ') : '';
  const {dial,mail}=publicOperatorContacts(l);
  const contacts=[dial,mail].filter((contact)=>contact!==null);
  // Older installations still serve the regional PILOT tagline from /api/legal.
  // Correct only that exact retired default for national platform positioning;
  // retain every custom tagline configured by the administrator.
  const tagline = l?.tagline === 'Маркетплейс выездной помощи грузовикам · Санкт-Петербург и Ленинградская область'
    ? 'TrakSOS — платформа помощи грузовому транспорту по всей России. Выездные услуги зависят от партнёров в регионе.'
    : l?.tagline;
  return (
    <footer className="site-footer">
      {standalone && <span className="note site-footer-about">Маркетплейс выездной помощи грузовому транспорту</span>}
      {!cookieOk && (
        <div className="banner col" role="note">
          <span className="note">Используем только необходимые cookie — чтобы вы оставались в аккаунте. Рекламных нет.</span>
          <button className="btn ghost small" onClick={() => { try { localStorage.setItem('traksos.cookie', '1'); } catch { /* */ } setCookieOk(true); }}>Понятно</button>
        </div>
      )}
      <span className="logo tr-approved-brand-logo"><img src={APPROVED_VISUALS.logo} width="220" height="37" alt="TrakSOS" /></span>
      <span className="note">{tagline}</span>
      {req && <span className="note">{req}</span>}
      {l?.address && <span className="note">{l.address}</span>}
      {contacts.length>0 && <span className="note site-footer-contacts">Поддержка: {contacts.map((contact,index)=>
        <span key={contact.href}>{index>0?' · ':''}<a href={contact.href}>{contact.label}</a></span>)}</span>}
      <span className="row note" style={{ gap: 12 }}>
        <a href="#/company">Компания</a><a href="#/offers">Оферты</a><a href="#/offer/privacy" data-home-privacy onClick={event=>{
          if(native.isApp||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||
             (location.hash!==''&&location.hash!=='#/'))return;
          // Store only on the originating home history entry, never globally.
          try{history.replaceState({...history.state,traksosHomePrivacyReturn:true},'');}catch{/* navigation is still available */}
        }}>Персональные данные</a><a href="#/rules">Правила площадки</a>
      </span>
      <span className="note">© {new Date().getFullYear()} {l?.brand ?? 'TrakSOS'}</span>
    </footer>
  );
}

function Bell({n}:{n:number}) {
  return (
    <a href="#/notifications" className="bell" aria-label={n ? `Уведомления: ${n} новых` : 'Уведомления'}>
      <NavGlyph glyph="bell" />{n > 0 && <span className="badge">{n > 99 ? '99+' : n}</span>}
    </a>
  );
}

function localStorageGet(k: string) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* */ } }

// PWA: cache only the public UI shell. Inside the Android APK the same assets
// are already bundled, and the browser service worker must not be installed.
if (!(window as any).TrakSOSNative && 'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const registerOfflineShell=() => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // The site remains usable online if offline-cache initialization fails.
    });
  };
  if(document.readyState==='complete')registerOfflineShell();
  else window.addEventListener('load', registerOfflineShell, { once: true });
}

createRoot(document.getElementById('root')!).render(
  <ToastProvider><ScreenErrorBoundary><App /></ScreenErrorBoundary></ToastProvider>
);
