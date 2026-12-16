import { TrakServiceIcon, type TrakServiceIconKind } from '../trakServiceIcon.tsx';
import { TrakAppPhone } from '../trakAppPhone.tsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {rememberNativeGuestTile,takeNativeGuestTile} from './nativeGuestTileReturn20261211.ts';
import { native } from '../native.ts';
import { nativeNoticeDestination } from '../nativeNoticeRoute.ts';
import { enrollFirstRoleTour } from './firstRoleTour.ts';
import { post, setToken, ApiError } from '../api.ts';
import { useAction, useMe, useToast, Field, go } from '../ui.tsx';
import { PUBLIC_HOME_TILES, MASTER_SPECIALTIES, rememberGuestService, rememberGuestAction, guestCustomerDestination, guestMapStationChoice, type GuestAction } from '../guestCatalog.ts';
import { OwnerDesktopHome20261120 } from './ownerDesktopHome20261120.tsx';
import { GuestAuthSupport } from './guestInfo.tsx';
import { partnerJoinAccount, partnerJoinNeedsSpecialties, partnerJoinOffer, partnerJoinLabel, partnerJoinConfirmed, partnerJoinDestination } from './partnerJoinPresentation20261209.ts';
import {useGuestPartnerMap} from './guestPartnerMapScope20261211.tsx';

const HERO_SLIDES = [
  { id: 'approved', label: 'Единая платформа TrakSOS', eyebrow: 'TRAKSOS · ПОМОЩЬ НА ДОРОГЕ И В ДЕЛЕ',
    description: 'Единая платформа для водителей, перевозчиков и всех, кто работает с грузовой техникой',
    caption: 'TrakSOS — платформа для всей России. Доступность выездных мастеров определяется по вашему региону.' },
  { id: 'rescue', label: 'Эвакуация грузового транспорта', eyebrow: 'TRAKSOS · ПОМОЩЬ НА ДОРОГЕ',
    description: 'Нужен эвакуатор? Опишите технику и маршрут, ознакомьтесь с предложениями исполнителей в личном кабинете.',
    caption: 'Наличие исполнителя и условия выезда зависят от региона и выбранной заявки.' },
  { id: 'service', label: 'Грузовые СТО и запись на ремонт', eyebrow: 'TRAKSOS · РЕМОНТ И ТЕХНИЧЕСКОЕ ОБСЛУЖИВАНИЕ',
    description: 'Ищите грузовые СТО, планируйте ремонт и обслуживание, следите за обращениями и историей работ.',
    caption: 'Запись доступна после входа при наличии подключённых станций.' },
] as const;
const HERO_ACTIONS = ['Зарегистрироваться','Узнать об эвакуации','Узнать о СТО'] as const;
const BROWSER_HERO_ACTIONS = ['Посмотреть услуги',HERO_ACTIONS[1],HERO_ACTIONS[2]] as const;


/** Approved 19 November visual system: recognisable service icons, not font glyph boxes. */
function PublicTileIcon({ id }: { id: typeof PUBLIC_HOME_TILES[number]['id'] }) {
  // Reuse the EXACT same approved service illustration on Android/mobile,
  // desktop PC and partner onboarding, not a mobile-only wrench for the STO.
  if(['van','tow','sto','consult','parts','insurance','ecu','inspection','tech'].includes(id))
    return <TrakServiceIcon kind={id as TrakServiceIconKind}/>;
  const shared = { fill:'none', stroke:'currentColor', strokeWidth:2, strokeLinecap:'round' as const, strokeLinejoin:'round' as const };
  return <svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true" focusable="false" {...shared}>
    {id === 'sos' ? <><path d="M24 5 45 42H3Z"/><path d="M24 17v13m0 6v1"/></>
      : id === 'air' ? <><circle cx="24" cy="25" r="4" fill="currentColor" stroke="none"/><path d="M15 16a12 12 0 0 0 0 18m18-18a12 12 0 0 1 0 18M9 10a20 20 0 0 0 0 30m30-30a20 20 0 0 1 0 30"/></>
      : id === 'sto' ? <><path d="M29 5a13 13 0 0 0-11 18L5 36a5 5 0 0 0 7 7l13-13A13 13 0 0 0 43 14l-9 9-9-2-2-9Z"/></>
      : id === 'ecu' ? <><rect x="11" y="11" width="26" height="26" rx="3"/><rect x="18" y="18" width="12" height="12" rx="1"/><path d="M17 4v7m7-7v7m7-7v7M17 37v7m7-7v7m7-7v7M4 17h7m-7 7h7m-7 7h7m26-14h7m-7 7h7m-7 7h7"/></>
      : id === 'parts' ? <><path d="M19 5h10l2 6 5 2 6-2 5 9-5 4v6l5 4-5 9-6-2-5 2-2 6H19l-2-6-5-2-6 2-5-9 5-4v-6l-5-4 5-9 6 2 5-2Z" transform="translate(0,-3) scale(.96)"/><circle cx="24" cy="24" r="8"/></>
      : <><path d="M24 4 42 12v14c0 10-7 17-18 20C13 43 6 36 6 26V12Z"/><path d="m15 25 6 6 12-13"/></>}
  </svg>;
}

function PublicDemoMapBackdrop() {
  // The public demonstration map is a bundled, immutable asset.
  // It is never replaced with text because of network quality.
  return <div className="public-map-static" role="img"
    aria-label="Утверждённая демонстрационная карта Санкт-Петербурга и Ленинградской области с условными отметками услуг; доступна без интернета" />;
}

// Роль выбирают только те, кто подключается работать. Остальные входят по номеру — кабинет определяется по ролям.
const JOIN_ROLES = [
  { id: 'master', name: 'Мастер', hint: 'Выездные работы; далее выбор специализаций' },
  { id: 'tow', name: 'Эвакуаторщик', hint: 'Заявки на грузовую эвакуацию' },
  { id: 'service', name: 'СТО', hint: 'Записи на ремонт и кабинет станции' },
  { id: 'insurer', name: 'Страховой агент', hint: 'Оформление полисов и страховых заявок' },
] as const;
type JoinRole = (typeof JOIN_ROLES)[number]['id'];
const PARTNER_SHOWCASES: Record<JoinRole,{tag:string;title:string;description:string;imageLabel:string}> = {
  tow: {tag:'01 · ЭВАКУАТОРЩИК',title:'Эвакуация тяжёлой техники',
    description:'Принимайте заявки на эвакуацию грузовиков, планируйте выезды и контролируйте выполнение заказов.',
    imageLabel:'Утверждённая кинематографичная иллюстрация эвакуатора TrakSOS — вариант 1'},
  master: {tag:'04 · ВЫЕЗДНОЙ МАСТЕР',title:'Ваши навыки востребованы',
    description:'Заявки по специализациям, диагностика транспорта и удобный рабочий кабинет выездного мастера.',
    imageLabel:'Утверждённая иллюстрация мастера с цифровым кабинетом TrakSOS — вариант 4'},
  service: {tag:'05 · СТО И СЕРВИС',title:'Новые клиенты для вашей СТО',
    description:'Онлайн-запись, обращения клиентов и управление грузовым сервисом.',
    imageLabel:'Утверждённая иллюстрация сервисного центра TrakSOS — вариант 5'},
  insurer: {tag:'07 · СТРАХОВОЙ АГЕНТ',title:'Страхование грузового транспорта',
    description:'Оформление страховых обращений, документы и работа с заявками в одном месте.',
    imageLabel:'Утверждённая иллюстрация страхового агента TrakSOS — вариант 7'},
};
const DEFAULT_PARTNER_SHOWCASE = {tag:'TRAKSOS · ПАРТНЁРСКАЯ ПЛАТФОРМА',
  title:'Выберите направление и станьте партнёром',
  description:'Мастера, эвакуаторы, СТО и страховые специалисты работают в единой системе.',
  imageLabel:'Грузовой автомобиль Scania — общий баннер партнёрской регистрации TrakSOS'};

type Intent = 'help' | 'login' | 'register' | 'join' | 'reset' | 'activate';

// Do not lose the server's useful error when an SMS request is rejected.
// The request ID is diagnostic only: no phone, password or code is logged.
function authErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  const requestId = error.data?.requestId;
  // Mixed-version deployments may still return the old provider-specific text.
  const message = error.code === 'sms_rejected'
    ? 'Не удалось отправить код. Повторите попытку позже или обратитесь в поддержку.'
    : error.message;
  return message + (typeof requestId === 'string' && requestId ? ' · Код обращения: ' + requestId : '');
}

/** Куда вести после входа: по ролям из ответа сервера */
export function homeFor(roles: string[], intent: Intent): string {
  if (intent === 'help') return '#/sos';
  const performer = roles.includes('master') || roles.includes('tow');
  if (intent === 'join') return roles.includes('insurer') ? '#/insurance' : performer ? '#/as/performer' : '#/as/service';
  if (roles.includes('admin')) return '#/as/admin';
  if (roles.includes('moderator')) return '#/as/moderator';
  if (roles.includes('courier')) return '#/courier';
  if (roles.includes('insurer')) return '#/insurance';
  if (roles.includes('inspection_operator')) return '#/inspections';
  if (roles.includes('client') || roles.includes('driver')) return '#/as/client';
  if (performer) return '#/as/performer';
  if (roles.includes('service')) return '#/as/service';
  return '#/as/client';
}

const GUEST_SERVICE_NAMES: Record<string,string> = {
  van:'Выездной мастер',tow:'Эвакуация',sto:'СТО и ремонт',
  ecu:'Специалисты ЭБУ',consult:'Консультация',parts:'Запчасти',
  insurance:'Страхование',inspection:'Техосмотр',sos:'Помощь SOS',
  air:'Эфир водителей',club:'Клуб TrakSOS',tech:'ТехБаза',
  garage:'Мой гараж',training:'Обучение',trakbot:'TrakBot'
};
export function Login({ driver, entry, serviceContext, mapStationId }: {
  driver?: boolean; entry?: Intent; serviceContext?: string; mapStationId?:string;
} = {}) {
  const { reload } = useMe();
  const { busy, run } = useAction();
  const [intent, setIntent] = useState<Intent | null>(driver ? 'login' : entry ?? null);
  const [heroSlide, setHeroSlide] = useState(0);
  const nativeServicesRef=useRef<HTMLDetailsElement>(null);
  useLayoutEffect(()=>{
    if(!native.isApp||entry||intent||!nativeServicesRef.current||!['','#','#/'].includes(location.hash))return;
    const id=takeNativeGuestTile();
    if(!id)return;
    const drawer=nativeServicesRef.current;
    const tile=Array.from(drawer.querySelectorAll<HTMLAnchorElement>('a[data-native-service]')).find(el=>el.dataset.nativeService===id);
    if(!tile)return;
    // Restore the native disclosure on Back; subsequent clicks use its native toggle.
    drawer.open=true;
    tile.focus({preventScroll:true});
    tile.scrollIntoView({block:'nearest'});
  },[entry,intent]);
  // Even a wide/resizable Android WebView remains the approved app guest flow.
  // Only desktop browsers may show the independently approved 617.png page.
  const [desktopPublic, setDesktopPublic] = useState(() => !native.isApp && window.matchMedia('(min-width: 900px)').matches);
  const partnerMap=useGuestPartnerMap();

  useEffect(() => {
    if (native.isApp) return;
    const q = window.matchMedia('(min-width: 900px)');
    const update = () => setDesktopPublic(q.matches);
    q.addEventListener('change',update);
    return () => q.removeEventListener('change',update);
  }, []);
  // Preserve only the explicitly entered phone during an auth form transition.
  // Direct login or registration visits start blank.
  useEffect(() => {
    if (!serviceContext || !Object.prototype.hasOwnProperty.call(GUEST_SERVICE_NAMES, serviceContext)) return;
    rememberGuestAction(serviceContext as GuestAction,
      serviceContext==='sto'?guestMapStationChoice(mapStationId):undefined);
  }, [serviceContext,mapStationId]);
  const [phone, setPhone] = useState(() => {
    try {
      if ((entry !== 'register' && entry !== 'login' && entry !== 'reset') || sessionStorage.getItem('traksos.authTransition') !== entry) return '+7 ';
      const draft = sessionStorage.getItem('traksos.authPhoneDraft') || '+7 ';
      sessionStorage.removeItem('traksos.authTransition');
      sessionStorage.removeItem('traksos.authPhoneDraft');
      return draft;
    } catch { return '+7 '; }
  });
  const startClientRegistration = () => {
    authGeneration.current += 1;
    cancelPendingLogin();
    try {
      sessionStorage.setItem('traksos.authTransition', 'register');
      sessionStorage.setItem('traksos.authPhoneDraft', phone);
    } catch { /* Strict private browsing */ }
    // The register route mounts a fresh form and restores the phone draft.
    // Avoid a transient, editable registration form on the old login route.
    go('register');
  };
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [inviteChange, setInviteChange] = useState(false);
  const [inviteNewPassword, setInviteNewPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [codeError, setCodeError] = useState('');
  const [codeStatus, setCodeStatus] = useState('');
  const [codeFieldError, setCodeFieldError] = useState('');
  const smsCodeRef = useRef<HTMLInputElement>(null);
  const smsPending = useRef(false);
  // UX only: the server remains the authority for resend and daily limits.
  const [smsDeadline, setSmsDeadline] = useState<{phone:string;until:number}|null>(null);
  const [smsNow, setSmsNow] = useState(Date.now);
  const smsDigits = phone.replace(/\D/g,'').replace(/^8/,'7');
  const resendSeconds = smsDeadline?.phone === smsDigits
    ? Math.max(0,Math.ceil((smsDeadline.until-smsNow)/1000)) : 0;
  useEffect(()=>{
    if(!smsDeadline)return;
    const timer=window.setInterval(()=>{
      const now=Date.now();
      setSmsNow(now);
      if(now>=smsDeadline.until)window.clearInterval(timer);
    },1000);
    return ()=>window.clearInterval(timer);
  },[smsDeadline]);
  const startSmsCooldown = (digits:string) => {
    const now=Date.now();
    setSmsNow(now);
    setSmsDeadline({phone:digits.replace(/^8/,'7'),until:now+60_000});
  };
  const [loginBusy, setLoginBusy] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [role, setRole] = useState<JoinRole | null>(null);
  const joinRoleGroupRef = useRef<HTMLDivElement>(null);
  const joinSpecialtiesRef = useRef<HTMLDetailsElement>(null);
  const [joinFieldError, setJoinFieldError] = useState<'role' | 'specialties' | null>(null);
  const [customerType, setCustomerType] = useState<'owner' | 'driver'>('owner');
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [hybridMasterService, setHybridMasterService] = useState(false);
  // A single vetted company may run both the mobile master and the fixed STO.
  // The two cabinets and their scopes stay separate; no extra public role card.
  const [specialtiesOpen, setSpecialtiesOpen] = useState(true);
  const [insurerOnly, setInsurerOnly] = useState(false);
  const [agree, setAgree] = useState(false);
  const toast = useToast();
  // The desktop "Услуги" link also works when opened from the sign-in form.
  // The destination is a real section, never a second/legacy landing page.
  useEffect(() => {
    if (intent) return;
    let pending = false;
    try {
      pending = sessionStorage.getItem('traksos.scrollPublicServices') === '1';
      sessionStorage.removeItem('traksos.scrollPublicServices');
    } catch { /* private browsing */ }
    if (!pending) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById('public-services')?.scrollIntoView({ behavior: 'auto', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [intent]);
  const [appealToken, setAppealToken] = useState<string | null>(null);
  const [appealText, setAppealText] = useState('');
  const [appealSent, setAppealSent] = useState(false);
  // A delayed SMS/login response must not authenticate a different phone or
  // redirect after the user has changed form or account. Each edit invalidates
  // the previous operation, including when this component unmounts.
  const authGeneration = useRef(0);
  // The visible busy state is not a synchronous request lock. Track the
  // generation that owns the lock so an obsolete response cannot unlock
  // a newer password attempt, even before React commits the next render.
  const loginPending = useRef<number | null>(null);
  const cancelPendingLogin = () => {
    loginPending.current = null;
    setLoginBusy(false);
  };
  useEffect(() => {
    authGeneration.current += 1;
    return () => { authGeneration.current += 1; };
  }, [phone, intent, password, code, role, customerType, hybridMasterService, specialties, inviteNewPassword]);

  const changeAuthPhone = (value: string) => {
    authGeneration.current += 1;
    setPhone(value);
    setPassword('');
    setInviteChange(false); setInviteNewPassword('');
    setCode('');
    setDevCode(null);
    setCodeError('');
    setCodeFieldError('');
    setCodeStatus('');
    setInsurerOnly(false);
    cancelPendingLogin();
    if (step === 'code') setStep('phone');
  };
  const otherAuthNumber = () => {
    authGeneration.current += 1;
    cancelPendingLogin();
    setStep('phone');
    setCode('');
    setDevCode(null);
    setPassword('');
    setInviteChange(false); setInviteNewPassword('');
    setCodeStatus('');
    setCodeError('');
    setCodeFieldError('');
    setInsurerOnly(false);
  };

  // Keep the reverse transition in sync with the route, just like registration.
  // Same-route or embedded driver forms retain their existing local behavior.
  const startPasswordLogin = () => {
    otherAuthNumber();
    if (!entry || driver || location.hash === '#/login') {
      setIntent('login');
      return;
    }
    try {
      sessionStorage.setItem('traksos.authTransition', 'login');
      sessionStorage.setItem('traksos.authPhoneDraft', phone);
    } catch { /* Strict private browsing */ }
    go('login');
  };

  // A routed auth form must clear its URL as well as local state on Back.
  // Otherwise the guest header links to #/login, #/register or #/join
  // have no effect after a previous visit to the same unchanged hash.
  const backToPublic = () => {
    authGeneration.current += 1;
    // Routed native forms must return through the actual home route. Do not mount
    // a transient landing in the auth component and consume its one-shot checkpoint.
    if (!native.isApp || !entry) setIntent(null);
    setStep('phone');
    setCode('');
    setDevCode(null);
    setPassword('');
    setInviteChange(false); setInviteNewPassword('');
    cancelPendingLogin();
    setCodeStatus('');
    try {
      sessionStorage.removeItem('traksos.authTransition');
      sessionStorage.removeItem('traksos.authPhoneDraft');
      // Cancelled service selection must not redirect the user's next
      // unrelated login into an earlier, abandoned request.
      sessionStorage.removeItem('traksos.pendingLandingAction');
      sessionStorage.removeItem('traksos.pendingCatalogChoice');
    } catch { /* Strict private browsing */ }
    if (entry) go('');
  };

  // Escape, keyboard focus and scroll locking apply only to the browser dialog.
  useEffect(() => {
    if (!intent || native.isApp) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusInitial = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.tr-auth-close')?.focus();
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        backToPublic();
      } else if (event.key === 'Tab') {
        const dialog = document.querySelector<HTMLElement>('.tr-auth-panel');
        if (!dialog) return;
        const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])'
        )).filter(el => el.getClientRects().length > 0);
        if (!controls.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.cancelAnimationFrame(focusInitial);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = oldOverflow;
    };
  }, [intent, entry]); // Browser auth routes provide their own independent dialog lifecycle.

  const partnerAccountType = partnerJoinAccount(role, hybridMasterService);
  const requiresJoinSpecialties = partnerJoinNeedsSpecialties(role, hybridMasterService);
  const selectJoinRole = (next: JoinRole) => {
    if (busy || smsPending.current || (intent === 'join' && role === next)) return;
    authGeneration.current += 1;
    setRole(next);
    if (next !== 'master' && next !== 'service') {
      setHybridMasterService(false);
      setSpecialties([]);
    }
    setAgree(false);
    setJoinFieldError(null);
    setCodeError('');
    setCodeStatus('');
    setInsurerOnly(false);
  };
  const changeJoinCabinet = () => {
    if (busy || smsPending.current) return;
    otherAuthNumber();
    setAgree(false);
    setJoinFieldError(null);
    setCodeStatus('Выберите кабинет и снова запросите код после доступного интервала.');
    requestAnimationFrame(() => joinRoleGroupRef.current?.focus());
  };
  const switchToInsurer = () => {
    if (busy || smsPending.current) return;
    otherAuthNumber();
    setRole('insurer');
    setIntent('join');
    setHybridMasterService(false);
    setSpecialties([]);
    setAgree(false);
    setJoinFieldError(null);
    requestAnimationFrame(() => joinRoleGroupRef.current?.focus());
  };
  async function sendCode() {
    if (busy || smsPending.current || (smsDeadline?.phone === smsDigits && smsDeadline.until > Date.now())) return;
    const generation = ++authGeneration.current;
    setCodeError('');
    setJoinFieldError(null);
    const digits = phone.replace(/\D/g, '');
    if (digits.length !== 11 || !/^[78]/.test(digits)) {
      setCodeError('Введите номер полностью: +7 и 10 цифр.');
      return;
    }
    if (intent === 'join' && !role) {
      setJoinFieldError('role');
      joinRoleGroupRef.current?.focus();
      return;
    }
    if (intent === 'join' && requiresJoinSpecialties && specialties.length === 0) {
      setJoinFieldError('specialties');
      setSpecialtiesOpen(true);
      requestAnimationFrame(() => joinSpecialtiesRef.current?.querySelector('summary')?.focus());
      return;
    }
    if (needAgree && !agree) {
      setCodeError('Для продолжения подтвердите согласие с условиями и обработкой данных.');
      return;
    }
    setInsurerOnly(false);
    setCodeStatus('Проверяем номер и отправляем SMS…');
    smsPending.current = true;
    try {
    const r = await run(async () => {
      try {
        return await post('/api/auth/code', { phone, purpose: intent === 'reset' || intent === 'activate' ? 'reset' : 'register',
          accountType: intent === 'join' ? partnerAccountType : intent === 'register' || intent === 'help' ? customerType : undefined });
      } catch (e) {
        // A failed SMS response for a phone already edited by the user must
        // not overwrite the current form with an error from the old number.
        if (generation !== authGeneration.current) return null;
        if (e instanceof ApiError && e.code === 'insurer_only') setInsurerOnly(true);
        if (e instanceof ApiError && e.code === 'too_often') startSmsCooldown(digits);
        setCodeError(authErrorMessage(e, 'Не удалось связаться с сервером. Проверьте интернет и повторите попытку.'));
        // Show one persistent, actionable error instead of repeating it in a toast.
        return null;
      }
    }, null);
    if (generation !== authGeneration.current) return;
    setCodeStatus('');
    if (r?.sent === true) {
      startSmsCooldown(digits);
      setCode('');
      setCodeFieldError('');
      setDevCode(r.devCode ?? null);
      setStep('code');
      setCodeError('');
    } else if (r) {
      setCodeError('Сервер не подтвердил отправку кода. Повторите попытку позже.');
    }
    } finally { smsPending.current = false; setCodeStatus(''); }
  }
  async function verify() {
    if (intent === 'join' && !role) return;
    if (intent === 'login') {
      if (loginPending.current !== null) return;
      const generation = ++authGeneration.current;
      setLoginError('');
      const digits = phone.replace(/\D/g, '');
      if (digits.length !== 11 || !/^[78]/.test(digits)) {
        setLoginError('Введите номер телефона полностью: +7 и 10 цифр.');
        return;
      }
      if (password.length > 128) {
        setLoginError('Пароль не может быть длиннее 128 символов.');
        return;
      }
      if (!password) {
        setLoginError('Введите пароль. Если забыли его, нажмите «Забыли пароль?».');
        return;
      }
      if (inviteChange && inviteNewPassword.length < 10) { setLoginError('Введите новый пароль (не менее 10 символов).'); return; }
      loginPending.current = generation;
      setLoginBusy(true);
      try {
        const login = await post('/api/auth/login', { phone, password, device: navigator.userAgent.slice(0, 200), ...(inviteChange ? {newPassword:inviteNewPassword}: {}) });
        if (generation === authGeneration.current) await signedIn(login, generation);
      } catch (e) {
        if (generation === authGeneration.current) {
          if (e instanceof ApiError && e.code === 'insurer_password_change_required') setInviteChange(true);
          setLoginError(authErrorMessage(e, 'Не удалось завершить вход. Проверьте соединение и повторите попытку.'));
        }
      } finally {
        if (loginPending.current === generation) cancelPendingLogin();
      }
      return;
    }
    if (busy || smsPending.current || password.length < 10 || password.length > 128) return;
    smsPending.current = true;
    setCodeError('');
    setCodeFieldError('');
    const generation = ++authGeneration.current;
    try {
    const r = await run(async () => {
      try {
        return await post('/api/auth/verify', { phone, code,
          role: intent === 'join' ? role : undefined,
          accountType: intent === 'join' ? partnerAccountType : intent === 'register' || intent === 'help' ? customerType : undefined,
          purpose: intent === 'reset' || intent === 'activate' ? 'reset' : 'register', password,
          ref: (() => { try { return localStorage.getItem('traksos.ref') ?? undefined; } catch { return undefined; } })(), device: navigator.userAgent.slice(0, 200), acceptOffers: agree });
      } catch (e) {
        if (generation !== authGeneration.current) return null;
        // Заблокирован — показываем форму обжалования, номер уже подтверждён кодом
        if (generation === authGeneration.current &&
            e instanceof ApiError && e.code === 'blocked' && e.data?.appealToken) {
          setAppealToken(e.data.appealToken);
          return null;
        }
        if (generation === authGeneration.current && e instanceof ApiError && e.code === 'insurer_only')
          setInsurerOnly(true);
        if (e instanceof ApiError && e.code === 'wrong_code') {
          setCodeFieldError(authErrorMessage(e,'Неверный код'));
          smsCodeRef.current?.focus();
        } else {
          setCodeError(authErrorMessage(e,'Не удалось подтвердить код. Повторите попытку.'));
        }
        return null;
      }
    }, null);
    if (r && generation === authGeneration.current) await signedIn(r, generation, true);
    } finally { smsPending.current = false; }
  }
  async function signedIn(r: any, generation: number, confirmedRegistration = false) {
      if (generation !== authGeneration.current) return;
      const roles: string[] = Array.isArray(r.user?.roles) ? r.user.roles.filter((value: unknown) => typeof value === 'string') : [];
      const confirmedPartner = intent !== 'join' || partnerJoinConfirmed(roles, role, hybridMasterService);
      if (intent === 'join') {
        try {
          sessionStorage.removeItem('traksos.masterSpecialties');
          if (confirmedPartner && requiresJoinSpecialties && roles.includes('master')) {
            sessionStorage.setItem('traksos.masterSpecialties', JSON.stringify(specialties));
          }
        } catch { /* private browsing */ }
      }
      toast(confirmedPartner ? 'Вы вошли' : 'Вы вошли, но выбранный кабинет не подтверждён сервером. Открываем доступный кабинет.');
      try { localStorage.removeItem('traksos.ref'); } catch { /* */ }
      // Consume the exact service selection BEFORE publishing the new
      // authenticated identity. React may render protected navigation during
      // reload(); a concurrent route effect must not steal or replay this hint.
      let pending: string | null = null;
      let pendingChoice: string | null = null;
      try {
        pending = sessionStorage.getItem('traksos.pendingLandingAction');
        pendingChoice = sessionStorage.getItem('traksos.pendingCatalogChoice');
        sessionStorage.removeItem('traksos.pendingLandingAction');
        sessionStorage.removeItem('traksos.pendingCatalogChoice');
      } catch { /* private browsing */ }
      // The exact protected hash already mounted the login form. Capture it
      // before reload publishes the identity; do not persist a cross-account
      // navigation intent. Its page will re-read the server with the new token.
      const notice = native.isApp && intent === 'login' ? nativeNoticeDestination(location.hash) : null;
      if (confirmedRegistration) enrollFirstRoleTour(intent,r.user,roles);
      setToken(r.token);
      // App connects realtime only after publishing the authenticated profile.
      // An eager connection_restored could supersede the first identity read.
      // Publishing the authenticated profile naturally unmounts this guest
      // form. Navigation after reload is part of the successful login, so do
      // not treat that intentional unmount as cancellation.
      await reload();
      // The protected page (or its permission error) is already the active
      // route. If a newer navigation happened during reload, do not overwrite it.
      if (notice) return;
      let qr: string | null = null;
      try { qr = sessionStorage.getItem('traksos.qr'); } catch { /* */ }
      const customer = roles.includes('client') || roles.includes('driver');
      const selectedDestination = customer ? guestCustomerDestination(pending,pendingChoice) : null;
      // Dual-role admins may choose a preferred workspace on their own device.
      // A new master registration still goes to the profile first.
      const preferredMode = (() => { try { return localStorage.getItem('traksos.mode'); } catch { return null; } })();
      const isAdminMaster = roles.includes('admin') && roles.includes('master');
      location.hash = qr ? '#/qr/' + qr
        : selectedDestination && intent !== 'join' ? selectedDestination
        : intent === 'join' ? (confirmedPartner ? partnerJoinDestination(roles, role) ?? homeFor(roles, 'login') : homeFor(roles, 'login'))
        : isAdminMaster && preferredMode === 'performer' ? '#/as/performer'
        : homeFor(roles, intent ?? 'login');
  }

  const partnerShowcase = intent === 'join' && role ? PARTNER_SHOWCASES[role] : DEFAULT_PARTNER_SHOWCASE;
  const partnerShowcaseKey = intent === 'join' ? (role ?? 'intro') : 'intro';
  const needAgree = !['login', 'reset'].includes(intent ?? '') || !!driver; // водитель по QR — обычно новый номер, согласие сразу
  const title = intent === 'activate' ? 'Активировать созданный администратором аккаунт' : intent === 'reset' ? 'Восстановить пароль' : intent === 'help' ? 'Помощь на дороге' : intent === 'join' ? 'Работать с TrakSOS' : intent === 'register' ? 'Регистрация в TrakSOS' : 'Вход по номеру телефона';
  const sub = intent === 'activate' ? 'Администратор уже назначил ваш кабинет. Подтвердите свой номер SMS-кодом и задайте личный пароль. Роли изменить при активации нельзя.' : intent === 'reset' ? 'Отправим один SMS-код для смены пароля.' : intent === 'help' ? 'Подтвердите номер — и сразу к заявке. Мастер позвонит на него.'
    : intent === 'join' ? 'Выберите, кем подключаетесь. После входа заполните профиль — проверим и откроем заявки.'
    : intent === 'register' ? 'Укажите номер телефона. Если аккаунта ещё нет, создадим его после подтверждения SMS-кодом.'  : 'Вход по паролю, без SMS. Если забыли пароль — восстановите доступ.'; // legacy description

  // The public page stays mounted beneath browser sign-in and registration.
  // Native Android keeps the separately approved full-screen auth experience.
  const showOverlay = !native.isApp && !!intent;

  const guestSosLink = (
    <a className="public-guest-sos" href="#/explore/sos">
      <span className="public-guest-sos-badge" aria-hidden="true">SOS</span>
      <span>Помощь на дороге</span>
    </a>
  );

  const mobileLanding = (
    <main className="public-home public-landing" id="public-home"
      inert={showOverlay || undefined} aria-hidden={showOverlay || undefined}>
      <div className="public-landing-head">
        <span className="public-landing-region">◉ TrakSOS — вся Россия</span>
        {guestSosLink}
      </div>

      <section className="public-hero public-brand-hero" aria-labelledby="public-main-title">
        <div className="public-hero-copy">
          <span className="public-eyebrow public-hero-measured">{HERO_SLIDES.map((slide,index)=>
            <span key={slide.id} className={heroSlide===index?'':'public-hero-inactive'} aria-hidden={heroSlide!==index||undefined}>{slide.eyebrow}</span>)}</span>
          <h1 className="public-hero-measured" id="public-main-title">
            {[<><em>Trak<b>SOS</b></em> —<br/>помощь в пути</>,
              <>Эвакуация грузовиков<br/>и помощь в пути<br/>с <em>Trak<b>SOS</b></em></>,
              <>Ремонт и запись в СТО<br/>для грузового транспорта<br/>с <em>Trak<b>SOS</b></em></>].map((title,index)=>
              <span key={HERO_SLIDES[index].id} className={heroSlide===index?'':'public-hero-inactive'} aria-hidden={heroSlide!==index||undefined}>{title}</span>)}
          </h1>
          <p className="public-hero-measured">{HERO_SLIDES.map((slide,index)=>
            <span key={slide.id} className={heroSlide===index?'':'public-hero-inactive'} aria-hidden={heroSlide!==index||undefined}>{slide.description}</span>)}</p>
          <div className="public-track-benefits" aria-label="Преимущества TrakSOS">
            <span><i aria-hidden="true">ϟ</i>Быстрое обращение</span>
            <span><i aria-hidden="true">✓</i>Проверка исполнителей</span>
            <span><i aria-hidden="true">⌖</i>По всей России</span>
            <span><i aria-hidden="true">▤</i>Работа с юрлицами</span>
          </div>
          <div className="public-actions">
            <button type="button" className="public-button public-button-sos"
              aria-controls={!native.isApp&&heroSlide===0?'public-services':undefined}
              onClick={() => {
                if(heroSlide!==0){go(heroSlide===1?'explore/tow':'explore/sto');return;}
                if(native.isApp){go('register');return;}
                const services=document.getElementById('public-services');
                services?.focus({preventScroll:true});
                services?.scrollIntoView({block:'start',behavior:'instant'});
              }}>
              {native.isApp ? HERO_ACTIONS[heroSlide] : <span className="public-hero-action-label">
                {BROWSER_HERO_ACTIONS.map((label,index)=><span key={label} className={heroSlide===index?'':'public-hero-inactive'}
                  aria-hidden={heroSlide!==index||undefined}>{label}</span>)}
              </span>}
            </button>
            {native.isApp&&<a className="public-button public-button-outline" href="#/login">Войти в TrakSOS</a>}
          </div>

          <div className="public-hero-caption public-hero-measured">{HERO_SLIDES.map((slide,index)=>
            <span key={slide.id} className={heroSlide===index?'':'public-hero-inactive'} aria-hidden={heroSlide!==index||undefined}>{slide.caption}</span>)}</div>
        </div>
        <div className={'public-hero-visual public-hero-slide-' + HERO_SLIDES[heroSlide].id} aria-hidden="true">
          <img className="public-hero-mobile-photo" src="/tracksos-approved-hero-owner-20261119-retouched.webp" alt="" loading="eager" decoding="async" />
        </div>
        <div className="public-hero-carousel" role="group" aria-label="Фотографии TrakSOS">
          <div className="public-hero-dots">
            {HERO_SLIDES.map((slide, index) => <button key={slide.id} type="button"
              className={'public-hero-dot' + (heroSlide === index ? ' active' : '')}
              aria-label={'Показать фото ' + (index + 1) + ': ' + slide.label}
              aria-pressed={heroSlide === index}
              onClick={() => setHeroSlide(index)} />)}
          </div>
          <button type="button" className="public-hero-prev" aria-label="Предыдущее фото"
            onClick={() => setHeroSlide((heroSlide + HERO_SLIDES.length - 1) % HERO_SLIDES.length)}>‹</button>
          <button type="button" className="public-hero-next" aria-label="Следующее фото"
            onClick={() => setHeroSlide((heroSlide + 1) % HERO_SLIDES.length)}>›</button>
          <span className="public-hero-slide-status" role="status">{HERO_SLIDES[heroSlide].label}</span>
        </div>
      </section>

      <div className="public-content-grid">
        <section className="public-real-services" id="public-services" tabIndex={-1} aria-labelledby="public-services-title">
          <div className="public-section-head public-services-a11y-title"><span className="public-section-kicker">ПОМОЩЬ ГРУЗОВИКАМ</span><h2 id="public-services-title">Все услуги TrakSOS</h2></div>
          <div className="public-service-tiles">
            {PUBLIC_HOME_TILES.map(({id,title,hint,href}) => (
              <a href={href} className={'public-service-tile public-service-' + id}
                key={id}>
                <span className="public-service-icon" aria-hidden="true"><PublicTileIcon id={id}/></span>
                <b>{title}</b><small>{hint}</small><span className="public-service-arrow">Далее <span aria-hidden="true">›</span></span>
              </a>
            ))}
          </div>
        </section>




        {!(window as any).TrakSOSNative && <aside className="public-app-card" aria-label="Приложение TrakSOS — информация о публикации">
          <div className="traksos-app-preview-copy">
            <span className="traksos-app-preview-kicker">Предпросмотр приложения</span>
            <h2>Приложение <em>TrakSOS</em></h2>
            <p>Заявки и связь с мастером в одном приложении.</p>
            <span className="traksos-app-preview-store">Скоро в RuStore</span>
            <small className="owner20-app-note">Ссылка на скачивание появится после публикации.</small>
            <a className="owner20-app-info traksos-app-preview-link" href="#/company" aria-label="Приложение TrakSOS — информация о публикации">Подробнее о приложении <span aria-hidden="true">→</span></a>
          </div>
          <TrakAppPhone className="public-app-phone"/>
        </aside>}
      </div>

      <section className="public-why-strip" aria-label="Преимущества сервиса">
        <article className="public-benefit public-benefit-community"><span className="public-benefit-icon">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M24 4 41 11v12c0 12-7 18-17 22C14 41 7 35 7 23V11Z" />
            <path d="m15 24 6 6 12-13"/>
          </svg></span><b>Надёжное сообщество</b><small>Реальный опыт, поддержка коллег и проверенные решения</small></article>
        <article className="public-benefit public-benefit-speed"><span className="public-benefit-icon">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M27 3 8 27h15l-3 18 20-25H25Z"/>
          </svg></span><b>Быстрая помощь</b><small>Оперативные ответы и конкретные действия в любой ситуации</small></article>
        <article className="public-benefit public-benefit-unified"><span className="public-benefit-icon">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m24 4 19 11-19 11L5 15Z"/><path d="m5 23 19 11 19-11M5 32l19 11 19-11"/>
          </svg></span><b>Всё в одном месте</b><small>Сервисы, инструменты и контакты для работы с грузовой техникой</small></article>
      </section>
      <div className="public-track-extras">
        <button type="button" className="public-track-insurance" onClick={() => { rememberGuestService('insurance'); go('explore/insurance'); }}>
          
          <span><b>Страхование грузового транспорта</b>
          <small>ОСАГО, КАСКО, груз, ответственность — заявка через TrakSOS</small></span>
          <strong>Оформить заявку →</strong>
        </button>
        <div className="public-track-extras-grid">
          <a href="#/explore/parts" className="public-track-extra public-track-parts" onClick={() => rememberGuestService('parts')}>
            <b>Запчасти</b><small>Доступность каталога проверим после входа</small><span aria-hidden="true">›</span>
          </a>
          <a href="#/explore/inspection" className="public-track-extra public-track-inspection" onClick={() => rememberGuestService('inspection')}>
            <b>Техосмотр</b><small>Информация и доступные варианты</small><span aria-hidden="true">›</span>
          </a>
          <a href="#/explore/tech" className="public-track-extra public-track-techbase">
            <b>ТехБаза</b><small>Коды ошибок, схемы и проверенные технические источники</small><span aria-hidden="true">›</span>
          </a>
        </div>
      </div>



      <div className="public-location-process-grid" id="public-how">
        <div className="public-how">
          <span className="public-section-kicker">ПОНЯТНЫЙ ПРОЦЕСС</span>
          <h2>Как получить помощь</h2>
          <div className="public-steps">
            <div><span>01</span><b>Опишите проблему</b><small>Поломка, автомобиль и место</small></div>
            <div><span>02</span><b>Выберите предложение</b><small>Когда появятся подходящие исполнители</small></div>
            <div><span>03</span><b>Следите за заявкой</b><small>Статус и связь с мастером</small></div>
          </div>
        </div>
        <section className="public-demo-map" id="public-map" aria-label="Как выглядит карта помощи">
          <div className="public-section-head"><span className="public-section-kicker">ЗОНА ОБСЛУЖИВАНИЯ</span><h2>Карта помощи</h2></div>
          <button type="button" className="public-map-partners" data-guest-partner-map-primary aria-haspopup="dialog" aria-expanded={partnerMap.open}
            onClick={event=>partnerMap.show(event.currentTarget)}>
            Открыть карту партнёров
          </button>
          <div className="public-map-wrap">
            <a className="public-map-static-link" href="https://yandex.ru/maps/2/saint-petersburg/?ll=30.314130%2C59.938630&z=10"
              target="_blank" rel="noopener noreferrer" aria-label="Открыть этот район в Яндекс Картах">
              <PublicDemoMapBackdrop />
            </a>
          </div>
          <a className="public-map-open-link" href="https://yandex.ru/maps/2/saint-petersburg/?ll=30.314130%2C59.938630&z=10"
            target="_blank" rel="noopener noreferrer">Открыть в Яндекс Картах ↗</a>
          <div className="public-map-legend"><span><i className="service"/>СТО</span><span><i className="master"/>Мастер</span><span><i className="tow"/>Эвакуация</span></div>
          <p className="public-demo-warning"><strong>Пример расположения услуг.</strong> Значки условные: это не реальные исполнители и не их доступность. Нажмите на карту, чтобы открыть Санкт-Петербург в Яндекс Картах.</p>
        </section>
        <div className="public-partner">
          <span className="public-section-kicker">ДЛЯ МАСТЕРОВ И СТО</span>
          <h2>Станьте партнёром TrakSOS</h2>
          <p>Подключайте свой сервис и работайте с заявками через отдельный кабинет.</p>
          <button type="button" className="public-button public-button-partner" onClick={() => go('join')}>Хотим работать</button>
        </div>
      </div>

    </main>
  );

  // Native Android is designed for thumb interaction: a welcome stage with
  // explicit sign-in/registration, followed by optional expandable services.
  // Browser mobile and 617 PC keep their independently approved layouts.
  const nativeLanding = (
    <main className="public-home public-landing tr-native-welcome" id="public-home"
      aria-label="Главная приложения TrakSOS">
      <section className="tr-native-welcome-stage" aria-labelledby="tr-native-welcome-title">
        <div className="tr-native-welcome-top">
          <span className="tr-native-welcome-kicker">TRAKSOS · ПОМОЩЬ ГРУЗОВИКАМ</span>
          {guestSosLink}
        </div>
        <div className="tr-native-welcome-photo">
          <img src="/tracksos-approved-hero-owner-20261119-retouched.webp"
            alt="Фирменный грузовик TrakSOS на дороге" loading="eager" decoding="async"/>
        </div>
        <h1 id="tr-native-welcome-title">Помощь в дороге — <em>в одном приложении</em></h1>
        <p>Выездные мастера, эвакуация, СТО и консультации. Заявки и история доступны после входа.</p>
        <div className="tr-native-welcome-actions">
          <a href="#/login" className="tr-native-welcome-login">Войти</a>
          <a href="#/register" className="tr-native-welcome-register">Зарегистрироваться</a>
        </div>
        <small>TrakSOS — платформа для всей России. Выездная помощь зависит от подключения партнёров в регионе.</small>
      </section>
      <details className="tr-native-welcome-services" id="public-services" ref={nativeServicesRef}>
        <summary>Услуги TrakSOS <span><span className="tr-native-services-show">Показать все</span><span className="tr-native-services-hide">Свернуть</span> <span className="tr-native-services-arrow" aria-hidden="true">⌄</span></span></summary>
        <nav className="tr-native-welcome-service-list" aria-label="Услуги TrakSOS">
          {PUBLIC_HOME_TILES.map(({id,title,href}) => (
            <a key={id} href={href} data-native-service={id} className={'public-service-tile tr-native-welcome-service-'+id}
              onClick={event=>{if(!event.defaultPrevented&&event.button===0&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey)rememberNativeGuestTile(id,href);}}>
              <span className="public-service-icon" aria-hidden="true"><PublicTileIcon id={id}/></span>
              <strong>{title}</strong><span aria-hidden="true">›</span>
            </a>
          ))}
        </nav>
      </details>
      <a href="#/join" className="tr-native-welcome-partner">Хотим работать с TrakSOS <span aria-hidden="true">›</span></a>
    </main>
  );
  if (!intent) return native.isApp ? nativeLanding : desktopPublic ? <OwnerDesktopHome20261120 /> : mobileLanding;

  return (
    <>
      {showOverlay && (desktopPublic ? <OwnerDesktopHome20261120 overlayBackground /> : mobileLanding)}
      {showOverlay && <div className="tr-auth-backdrop" onClick={backToPublic} aria-hidden="true" />}
      <main className={'auth-desktop-layout' + (showOverlay ? ' tr-auth-panel tr-auth-panel--' + intent : '')}
        role={showOverlay ? 'dialog' : undefined} aria-modal={showOverlay ? true : undefined}
        aria-labelledby={showOverlay ? 'tr-auth-title' : undefined}>
      <section className="auth-desktop-form">
      {showOverlay && <button type="button" className="tr-auth-close" onClick={backToPublic} aria-label="Закрыть окно">×</button>}
      {intent === 'login' && step === 'phone' && <div className="auth-entry-options" aria-label="Варианты входа">
        <button type="button" onClick={() => setIntent('login')}>Войти по номеру</button>
        <button type="button" onClick={() => go('join')}>Хочу работать с TrakSOS</button>
      </div>}
      {intent === 'register' && step === 'phone' && <nav className="guest-signup-kind" aria-label="Тип регистрации">
        <a href="#/register" aria-current={intent === 'register' ? 'page' : undefined}>Клиент</a>
        <a href="#/join" aria-current={intent === 'join' ? 'page' : undefined}>Зарегистрироваться как партнёр</a>
      </nav>}
      <div>
        {serviceContext && GUEST_SERVICE_NAMES[serviceContext] &&
          <span className="label" style={{display:'block',color:'var(--accent)',marginBottom:8}}>Вы выбрали: {GUEST_SERVICE_NAMES[serviceContext]}</span>}
        <h1 id="tr-auth-title">{title}</h1>
        <div className="sub">{serviceContext === 'sos' && intent === 'login'
          ? 'После входа выберите выездного мастера, эвакуатор или СТО. Переход на этот экран не отправляет заявку.'
          : serviceContext==='sto' && guestMapStationChoice(mapStationId)
            ? 'После входа проверим доступность выбранной СТО и откроем её карточку. Запись автоматически не создаётся.'
            : sub}</div>
      </div>

      {appealToken ? (
        <div className="card">
          <b>Аккаунт заблокирован</b>
          {appealSent ? <span className="note">Обжалование отправлено модератору. Ответ придёт по SMS в течение суток.</span> : <>
            <span className="note">Не согласны — опишите, что произошло. Модератор разберётся; если блокировка ошибочная, снимем её.</span>
            <textarea className="field" value={appealText} onChange={(e) => setAppealText(e.target.value)} placeholder="Что произошло, номер заявки, почему вы не согласны" />
            <button className="btn" disabled={busy || appealText.trim().length < 10} onClick={async () => { if (await run(() => post('/api/appeals/blocked', { phone, appealToken, text: appealText }), 'Отправлено модератору')) setAppealSent(true); }}>Оспорить блокировку</button>
          </>}
        </div>
      ) : intent === 'login' ? (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <Field label="Телефон"><input className="field" type="tel" autoComplete="username" value={phone} onChange={(e) => { changeAuthPhone(e.target.value); setLoginError(''); }} /></Field>
          <Field label="Пароль"><input className="field" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => { authGeneration.current += 1; cancelPendingLogin(); setPassword(e.target.value); setInviteChange(false); setInviteNewPassword(''); setLoginError(''); }} /></Field>
          {inviteChange && <Field label="Придумайте свой пароль (от 10 символов)"><input className="field" type="password" autoComplete="new-password" minLength={10} maxLength={128} value={inviteNewPassword} onChange={e=>{authGeneration.current+=1;cancelPendingLogin();setInviteNewPassword(e.target.value);}} /></Field>}
          {loginError && <div role="alert" className="card" style={{ borderColor: 'var(--danger, #e25b69)' }}>{loginError}</div>}
          <button className="btn" disabled={loginBusy}>{loginBusy ? 'Входим…' : inviteChange ? 'Установить пароль и войти' : 'Войти'}</button>
          <button type="button" className="btn ghost" onClick={startClientRegistration}>Нет аккаунта? Зарегистрироваться</button>
          <button type="button" className="btn ghost" onClick={() => {
            otherAuthNumber();
            if(driver){setIntent('reset');return;}
            try {
              sessionStorage.setItem('traksos.authTransition','reset');
              sessionStorage.setItem('traksos.authPhoneDraft',phone);
            } catch { /* private browsing */ }
            go('reset');
          }}>Забыли пароль?</button>
          <button type="button" className="btn ghost" onClick={backToPublic}>Назад</button>
        </form>
      ) : step === 'phone' ? (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
          {intent === 'register' && <div className="stack" role="group" aria-label="Выбор кабинета при регистрации">
            <span className="label">Как вы пользуетесь TrakSOS?</span>
            <span className="note">Выберите подходящий кабинет. Для клиента и исполнителя используются разные рабочие разделы.</span>
            <div className="grid2">
              <button type="button" className="seg" aria-pressed={customerType === 'owner'} onClick={() => setCustomerType('owner')}>Владелец / автопарк</button>
              <button type="button" className="seg" aria-pressed={customerType === 'driver'} onClick={() => setCustomerType('driver')}>Водитель автопарка</button>
            </div>
            {customerType === 'driver' && <span className="note">После входа владелец сможет привязать вас к своей машине по приглашению или QR-коду.</span>}
            <span className="note">Для регистрации мастера, эвакуаторщика, СТО или страхового агента откройте «Для партнёров».</span>
          </div>}
          {intent === 'help' && <div className="stack" role="group" aria-label="Тип клиента">
            <span className="label">Как вы пользуетесь транспортом?</span>
            <div className="grid2">
              <button type="button" className="seg" aria-pressed={customerType === 'owner'} onClick={() => setCustomerType('owner')}>Владелец / автопарк</button>
              <button type="button" className="seg" aria-pressed={customerType === 'driver'} onClick={() => setCustomerType('driver')}>Водитель автопарка</button>
            </div>
            {customerType === 'driver' && <span className="note">После входа владелец сможет привязать вас к своей машине по приглашению или QR-коду.</span>}
          </div>}
          {intent === 'join' && <div className="stack">
            <span className="label" id="join-role-heading">Кем вы хотите работать?</span>
            <span className="note">Если вы уже получали код и открыли форму заново, выберите кабинет и запросите код повторно. Пароль и SMS-код не сохраняются.</span>
            <div className="guest-partner-roles" role="group" aria-labelledby="join-role-heading" tabIndex={-1} ref={joinRoleGroupRef}
              aria-describedby={joinFieldError === 'role' ? 'join-role-error' : undefined}>
            {JOIN_ROLES.map((r) => (
              <button key={r.id} type="button" className={'opt guest-partner-role guest-partner-role-' + r.id} aria-pressed={role === r.id}
                aria-label={r.name} aria-describedby={'join-role-hint-' + r.id}
                disabled={busy} onClick={() => selectJoinRole(r.id)}>
                <span className="guest-partner-role-label"><TrakServiceIcon kind={r.id}/><b>{r.name}</b></span>
                <small id={'join-role-hint-' + r.id}>{r.hint}</small>
              </button>
            ))}
            </div>
            {joinFieldError === 'role' && <span id="join-role-error" role="alert" className="note">Выберите, кем хотите работать с TrakSOS.</span>}
            {role === 'insurer' && <span className="note">Страховые агенты подключаются по отдельным правилам. Доступность регистрации проверяется сервером. Если подключение недоступно, обратитесь в поддержку TrakSOS.</span>}
            <div className={'guest-partner-mobile-preview partner-art-'+partnerShowcaseKey}
              role="img" aria-label={partnerShowcase.imageLabel}>
              <div className="guest-partner-mobile-preview-copy">
                <b>{partnerShowcase.tag}</b><span>{partnerShowcase.title}</span>
              </div>
            </div>
            {(role === 'master' || role === 'service') && <label className="agree guest-partner-hybrid">
              <input type="checkbox" checked={hybridMasterService} disabled={busy} onChange={event=>{setHybridMasterService(event.target.checked);setAgree(false);setJoinFieldError(null);setCodeError('');}}/>
              <span><b>Работаю и выездным мастером, и в своей СТО</b> — открыть оба кабинета, профиль работ и режим работы каждого отдельно</span>
            </label>}
            {requiresJoinSpecialties && <details className="guest-master-specialties" ref={joinSpecialtiesRef} open={specialtiesOpen}
              aria-describedby={joinFieldError === 'specialties' ? 'join-specialties-error' : undefined}>
              <summary onClick={event => { event.preventDefault(); setSpecialtiesOpen(v => !v); }}>
                Специализации выездного мастера · выбрано: {specialties.length} <span aria-hidden="true">⌄</span>
              </summary>
              <span className="label">Можно выбрать несколько вариантов</span>
              {joinFieldError === 'specialties' && <span id="join-specialties-error" role="alert" className="note">Выберите хотя бы одну специализацию мастера.</span>}
              <div className="guest-master-specialties-grid">
                {MASTER_SPECIALTIES.map(item => <button key={item.id} type="button" className="seg"
                  aria-pressed={specialties.includes(item.id)}
                  disabled={busy} onClick={() => {setJoinFieldError(null);setSpecialties(current => current.includes(item.id)
                    ? current.filter(id => id !== item.id) : [...current,item.id]);}}>{item.name}</button>)}
              </div>
            </details>}
          </div>}
          <Field label="Телефон">
            <input className="field" type="tel" inputMode="tel" autoComplete="tel" value={phone} disabled={intent === 'join' && busy} onChange={(e) => changeAuthPhone(e.target.value)} />
          </Field>
          {insurerOnly && <div className="card stack" role="alert">
            <b>Для этого номера доступен только страховой кабинет</b>
            <span className="note">Выберите роль «Страховой агент» в разделе «Для партнёров». Другой тип аккаунта на этот номер создать нельзя.</span>
            <button className="btn" type="button" disabled={busy} onClick={switchToInsurer}>Перейти к регистрации страхового агента</button>
          </div>}
          {needAgree && <label className="row note" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <input type="checkbox" checked={agree} disabled={intent === 'join' && busy} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
            <span>{intent === 'activate' ? 'Согласен на ' : <>Согласен с {intent === 'join' ? <a href={partnerJoinOffer(role)} target="_blank" rel="noreferrer">агентским договором</a> : <a href="#/offer/client" target="_blank" rel="noreferrer">офертой</a>} и на </>}<a href="#/offer/privacy" target="_blank" rel="noreferrer">обработку персональных данных</a></span>
          </label>}
          {codeError && <div className="card" role="alert" style={{ borderColor: 'var(--danger, #e25b69)' }}>{codeError}</div>}
          {codeStatus && <div className="note" role="status">{codeStatus}</div>}
          <button className="btn" disabled={busy || resendSeconds > 0}>{busy ? 'Отправляем…' : resendSeconds > 0 ? 'Получить код через '+resendSeconds+' с' : 'Получить код'}</button>
          {intent !== 'login' && <button type="button" className="btn ghost" onClick={startPasswordLogin}>Уже есть аккаунт? Войти по паролю</button>}
          {!driver && <button type="button" className="btn ghost" onClick={backToPublic}>Назад</button>}
        </form>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          {intent === 'join' && <div className="card stack"><b>Выбранный кабинет: {partnerJoinLabel(role, hybridMasterService)}</b>
            <button type="button" className="btn ghost" disabled={busy} onClick={changeJoinCabinet}>Изменить кабинет</button>
            <span className="note">При смене кабинета потребуется новый запрос кода и согласие с условиями выбранного кабинета.</span>
          </div>}
          <Field label={`Код из SMS на ${phone}`} hint={devCode ? `Тестовый режим: код ${devCode}` : undefined}>
            <input className="field" ref={smsCodeRef} inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code}
              aria-invalid={!!codeFieldError} aria-describedby={codeFieldError?'auth-code-field-error':undefined}
              onChange={(e) => { authGeneration.current += 1; setCodeFieldError(''); setCode(e.target.value.replace(/\D/g, '')); }} style={{ fontSize: 24, letterSpacing: 8, textAlign: 'center' }} />
            {codeFieldError && <span id="auth-code-field-error" className="note" role="alert">{codeFieldError}</span>}
          </Field>
          <Field label={intent === 'reset' || intent === 'activate' ? 'Новый пароль' : 'Придумайте пароль (минимум 10 символов)'} hint="От 10 до 128 символов">
            <input className="field" type="password" autoComplete="new-password" value={password} onChange={(e) => { authGeneration.current += 1; setPassword(e.target.value); }} minLength={10} maxLength={128} />
          </Field>
          {codeError && <div className="card" role="alert">{codeError}</div>}
          {codeStatus && <div className="note" role="status">{codeStatus}</div>}
          <button className="btn" disabled={busy || code.length < 4 || password.length < 10 || password.length > 128}>{intent === 'reset' ? 'Изменить пароль' : intent === 'activate' ? 'Активировать аккаунт' : 'Зарегистрироваться'}</button>
          {insurerOnly && <button type="button" className="btn" disabled={busy} onClick={switchToInsurer}>Перейти к страховому кабинету</button>}
          <button type="button" className="btn ghost" disabled={busy || resendSeconds > 0} onClick={sendCode}>{resendSeconds > 0 ? 'Отправить код ещё раз через '+resendSeconds+' с' : 'Отправить код ещё раз'}</button>
          <button type="button" className="btn ghost" onClick={otherAuthNumber}>Другой номер</button>
        </form>
      )}
      {showOverlay && !appealToken && <GuestAuthSupport />}
      </section>
      {!showOverlay && <aside className={'auth-desktop-showcase partner-showcase partner-art-'+partnerShowcaseKey}
        aria-label="Иллюстрация выбранного направления партнёрства TrakSOS">
        <div key={'visual-'+partnerShowcaseKey} className="auth-desktop-showcase-photo"
          role="img" aria-label={partnerShowcase.imageLabel}/>
        <div className="auth-desktop-showcase-copy" aria-live="polite" aria-atomic="true">
          <span>{partnerShowcase.tag}</span>
          <h2>{partnerShowcase.title}</h2>
          <p>{partnerShowcase.description}</p>
        </div>
        <span className="partner-showcase-footnote">Кинематографичная иллюстрация возможностей TrakSOS</span>
      </aside>}
      </main>
    </>
  );
}
