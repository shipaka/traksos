// Связь с сервером: HTTP + WebSocket. Токен хранится в localStorage (в Android — тоже, внутри WebView).

declare const __API_URL__: string;
export const API_URL = (window as any).TRAKSOS_API ?? (__API_URL__ || '');

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string | null) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* приватный режим */ } },
};

let token: string | null = store.get('traksos.token');
export const getToken = () => token;
export function setToken(t: string | null) {
  if (token !== t) {
    // Once the root manages realtime, a different bearer needs a fresh
    // confirmed profile before any new socket can be opened.
    realtimeProfileEpoch++;
    if(wsProfileScope!==undefined)wsProfileScope=null;
    disconnectWs();
    // A failed POST retains its idempotency key in module memory as well as
    // sessionStorage. NEVER reuse that key for another signed-in account.
    fallbackPending = null;
    store.set('traksos.offlineIdentity', null);
    try { sessionStorage.removeItem('traksos.pendingOrder'); } catch { /* unavailable */ }
    store.set('traksos.savedOrderDraft.v1', null);
    try { sessionStorage.removeItem('traksos.prefill'); } catch { /* unavailable */ }
  }
  token = t;
  store.set('traksos.token', t);
}

// Different browser tabs share localStorage but each JS bundle keeps its own
// in-memory bearer token. Reflect external login/logout immediately, never
// continue dispatching requests with a signed-out or replaced account.
window.addEventListener('storage', event => {
  if (event.key !== 'traksos.token' && event.key !== null) return;
  try { if (event.storageArea !== localStorage) return; }
  catch { return; } // Storage access may be denied in private mode.
  const externalToken = event.key === null ? null : event.newValue;
  if (externalToken === token) return;
  setToken(externalToken);
  window.dispatchEvent(new Event('traksos-auth-external-change'));
});

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public data?: any) { super(message); }
}

// A sandbox must reject remote API calls in every authenticated transport,
// including protected image downloads, not just JSON requests.
function assertSandboxOrigin() {
  const remoteOrigin = new URL(API_URL || location.origin, location.origin).origin !== location.origin;
  let sandboxMode = false;
  try {
    sandboxMode = sessionStorage.getItem('traksos.sandboxMode') === '1';
  } catch {
    if (remoteOrigin) throw new ApiError(403, 'sandbox_storage_unavailable',
      'Невозможно проверить изоляцию тестового окружения');
  }
  if (sandboxMode && remoteOrigin)
    throw new ApiError(403, 'sandbox_wrong_origin', 'Тестовые запросы не могут обращаться к другому серверу');
}

export async function api<T = any>(method: string, path: string, body?: unknown, options?: { idempotencyKey?: string }): Promise<T> {
  assertSandboxOrigin();
  // Bind authentication to THIS request, not to a token that may have been
  // replaced by a successful login while its response was in flight.
  const requestToken = token;
  let r: Response, j: any;
  // The deadline includes both headers AND the complete response body.
  // A peer can send headers promptly and then stop transmitting JSON.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), method === 'GET' ? 12_000 : 30_000);
  try {
    r = await fetch(API_URL + path, {
      method,
      headers: { 'content-type': 'application/json', ...(requestToken ? { authorization: `Bearer ${requestToken}` } : {}), ...(options?.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: timeout.signal,
    });
    // Preserve the existing null fallback for non-JSON HTTP bodies, but
    // do not misrepresent a failed/aborted body download as a success.
    try { j = await r.json(); }
    catch (error) {
      if (timeout.signal.aborted || !(error instanceof SyntaxError)) throw error;
      j = null;
    }
    if (timeout.signal.aborted) throw new Error('Response deadline exceeded');
  } catch {
    // A request that failed after another login is an obsolete request, NOT
    // proof that the newly signed-in account is offline.
    if (token !== requestToken)
      throw new ApiError(409, 'session_changed', 'Сессия изменилась. Откройте раздел снова.');
    window.dispatchEvent(new CustomEvent('traksos-connection', { detail: { online: false } }));
    throw new ApiError(0, 'network', 'Нет связи с сервером. Проверьте интернет.');
  } finally {
    clearTimeout(timer);
  }
  if (token === requestToken)
    window.dispatchEvent(new CustomEvent('traksos-connection', { detail: { online: true } }));
  // Response payloads belong to the account that sent the request. Even a
  // successful 200 from an old session must not populate the new account's
  // shared React views after logout or a different sign-in.
  if (token !== requestToken)
    throw new ApiError(409, 'session_changed', 'Сессия изменилась. Откройте раздел снова.');
  if (r.status === 401 && requestToken && token === requestToken) {
    setToken(null);
    // The app must drop the cached workspace immediately; a hash redirect
    // alone leaves the old React identity mounted until a manual reload.
    window.dispatchEvent(new Event('traksos-auth-expired'));
    location.hash = '#/login';
  }
  if (!r.ok) throw new ApiError(r.status, j?.error ?? 'error', j?.message ?? 'Ошибка', { ...(j?.data ?? {}), requestId: j?.requestId ?? r.headers.get('x-request-id') });
  return j as T;
}


/**
 * Explicit retry for the *same* new order after an ambiguous mobile response.
 * No automatic POST replay. Server verifies key + canonical request payload,
 * and returns the existing order instead of creating another bank hold.
 * Only a hash and random key (no address, vehicle or description) are persisted.
 */
type PendingOrderKey = { fingerprint: string; key: string; createdAt: number };
let fallbackPending: PendingOrderKey | null = null;

// A React form can recreate the SAME request with a different object-key
// insertion order after reconnect. Fingerprint the JSON meaning, not its
// JavaScript property order, or an ambiguous POST could get a fresh key.
function canonicalOrderJson(body: unknown): string {
  const value = JSON.parse(JSON.stringify(body));
  const sorted = (item: any): any => {
    if (Array.isArray(item)) return item.map(sorted);
    if (item !== null && typeof item === 'object') {
      const result: Record<string, unknown> = {};
      for (const key of Object.keys(item).sort()) result[key] = sorted(item[key]);
      return result;
    }
    return item;
  };
  return JSON.stringify(sorted(value));
}
async function fingerprintOrder(body: unknown): Promise<string> {
  const canonical = canonicalOrderJson(body);
  const message = new TextEncoder().encode(canonical);
  if (!globalThis.crypto?.subtle) return 'memory:' + canonical;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', message);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
function newOrderRequestKey() {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return 'web-' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
export async function postOrder<T = any>(body: unknown): Promise<T> {
  // Hashing the request is async on mobile WebView. If another tab logs in
  // while it runs, never submit THIS user's unfinished form as the new user.
  const orderToken = token;
  const fingerprint = await fingerprintOrder(body);
  if (orderToken !== token)
    throw new ApiError(409, 'session_changed', 'Сессия изменилась. Проверьте заявку перед отправкой.');
  const now = Date.now();
  let saved = fallbackPending;
  if (!fingerprint.startsWith('memory:')) {
    try {
      const item = sessionStorage.getItem('traksos.pendingOrder');
      if (item) saved = JSON.parse(item) as PendingOrderKey;
    } catch { /* private storage: retain the in-memory request identity */ }
  }
  const same = saved && saved.fingerprint === fingerprint &&
    now - saved.createdAt >= 0 && now - saved.createdAt < 24 * 60 * 60 * 1000;
  const pending: PendingOrderKey = same ? saved : { fingerprint, key: newOrderRequestKey(), createdAt: now };
  fallbackPending = pending;
  if (!fingerprint.startsWith('memory:')) {
    try { sessionStorage.setItem('traksos.pendingOrder', JSON.stringify(pending)); } catch { /* private mode */ }
  }
  // A timeout can mean the server already created the order. Keep the key on
  // *every* error until the user retries this exact unchanged form.
  const result = await api<T>('POST', '/api/orders', body, { idempotencyKey: pending.key });
  if (fallbackPending?.key === pending.key) fallbackPending = null;
  try {
    const item = sessionStorage.getItem('traksos.pendingOrder');
    if (item && (JSON.parse(item) as PendingOrderKey).key === pending.key)
      sessionStorage.removeItem('traksos.pendingOrder');
  } catch { /* private mode */ }
  return result;
}

export const get = <T = any>(p: string) => api<T>('GET', p);
export const post = <T = any>(p: string, b: unknown = {}) => api<T>('POST', p, b);
export const put = <T = any>(p: string, b: unknown = {}) => api<T>('PUT', p, b);
export const patch = <T = any>(p: string, b: unknown = {}) => api<T>('PATCH', p, b);
export const del = <T = any>(p: string) => api<T>('DELETE', p);

// WebSocket с переподключением ---------------------------------------------

type Listener = (e: any) => void;
const listeners = new Set<Listener>();
let ws: WebSocket | null = null;
let retry = 0;
let closedByUs = false;
let wsConnectingGeneration: number | null = null;
let wsGeneration = 0;
let wsRetryTimer: ReturnType<typeof setTimeout> | null = null;
// Undefined preserves standalone transport usage. The root opts in once,
// then null means paused until its current confirmed profile is committed.
let wsProfileScope: string | null | undefined;
let realtimeProfileEpoch = 0;
export const getRealtimeProfileEpoch = () => realtimeProfileEpoch;
// Private chat reads are allowed only after the root confirms the profile.
// This local epoch is an invalidation key, not server-side authority.
export const getRealtimeReadBinding = (): number | null =>
  typeof wsProfileScope==='string' && token && navigator.onLine ? wsGeneration : null;
export function setRealtimeProfileScope(scope: string | null) {
  if(wsProfileScope===scope)return;
  wsProfileScope=scope;
  disconnectWs();
}

export function onEvent(fn: Listener) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function currentWsAttempt(generation: number, sessionToken: string) {
  return wsProfileScope!==null && !closedByUs && generation===wsGeneration && token===sessionToken && navigator.onLine;
}
function currentSocket(socket: WebSocket, generation: number, sessionToken: string) {
  return ws===socket && currentWsAttempt(generation,sessionToken);
}
function emitWs(socket: WebSocket, generation: number, sessionToken: string, event: any) {
  // A listener can synchronously log out or switch account. Recheck before
  // delivering to the next listener, not only before parsing the message.
  for(const listener of listeners){
    if(!currentSocket(socket,generation,sessionToken)||socket.readyState!==1)return;
    listener(event);
  }
}
function scheduleWsRetry(generation: number, sessionToken: string) {
  if(!currentWsAttempt(generation,sessionToken)||wsRetryTimer!==null)return;
  retry=Math.min(retry+1,6);
  const ceiling=500*2**retry;
  const delay=Math.floor(ceiling*(0.75+0.25*Math.random()));
  const timer=setTimeout(()=>{
    // A canceled callback already queued by the browser must not clear a
    // replacement timer or restart another account's connection.
    if(wsRetryTimer!==timer || !currentWsAttempt(generation,sessionToken))return;
    wsRetryTimer=null;
    connectWs();
  },delay);
  wsRetryTimer=timer;
}

export function connectWs() {
  if (wsProfileScope===null || !token || !navigator.onLine || wsRetryTimer!==null ||
      wsConnectingGeneration===wsGeneration || (ws && ws.readyState <= 1)) return;
  closedByUs=false;
  const sessionToken=token;
  const generation=wsGeneration;
  wsConnectingGeneration=generation;
  // A short-lived one-use ticket replaces putting the 90-day bearer token
  // in /ws URLs, which reverse proxies might log.
  void post<{ticket:string}>('/api/auth/realtime-ticket').then(result=>{
    if(!currentWsAttempt(generation,sessionToken))return;
    const ticket=result?.ticket;
    if(typeof ticket!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(ticket))
      throw new Error('Invalid realtime ticket');
    const base=API_URL || location.origin;
    const url=base.replace(/^http/,'ws')+'/ws?ticket='+encodeURIComponent(ticket)+'&hints=1';
    const socket=new WebSocket(url);
    ws=socket;
    let openedAt:number|null=null;
    socket.onopen=()=>{
      if(!currentSocket(socket,generation,sessionToken)){
        socket.close();return;
      }
      openedAt=performance.now();
      // Keep backoff across short-lived connections during overload.
      // Reset only after a stable connection (or an explicit session change).
      if(wsRetryTimer!==null){clearTimeout(wsRetryTimer);wsRetryTimer=null;}
      emitWs(socket,generation,sessionToken,{type:'connection_restored'});
    };
    socket.onmessage=(m)=>{
      if(!currentSocket(socket,generation,sessionToken)||socket.readyState!==1)return;
      let e:any;
      try{e=JSON.parse(m.data);}catch{return;}
      emitWs(socket,generation,sessionToken,e);
    };
    socket.onclose=()=>{
      if(ws!==socket || generation!==wsGeneration || token!==sessionToken)return;
      ws=null;
      if(openedAt!==null && performance.now()-openedAt>=15_000)retry=0;
      scheduleWsRetry(generation,sessionToken);
    };
    socket.onerror=()=>{ /* current onclose schedules a bounded reconnect */ };
  }).catch(()=>{
    scheduleWsRetry(generation,sessionToken);
  }).finally(()=>{
    if(wsConnectingGeneration===generation)wsConnectingGeneration=null;
  });
}

function invalidateWs(resetBackoff: boolean) {
  wsGeneration++;
  closedByUs=true;
  if(resetBackoff)retry=0;
  if(wsRetryTimer!==null){clearTimeout(wsRetryTimer);wsRetryTimer=null;}
  const previous=ws;
  ws=null;
  previous?.close();
  window.dispatchEvent(new Event('traksos-realtime-scope'));
}

export function disconnectWs() {
  invalidateWs(true);
}

window.addEventListener('online',()=>{
  if(token)connectWs();
});
window.addEventListener('offline',()=>{
  // Invalidate pending ticket requests and the old socket. The managed
  // root must publish a fresh profile after reconnect; offline identity
  // is navigation-only and cannot resume realtime.
  realtimeProfileEpoch++;
  if(wsProfileScope!==undefined)wsProfileScope=null;
  invalidateWs(false);
});


// Форматирование -----------------------------------------------------------

export function rub(kopecks: number | null | undefined) {
  if (kopecks == null) return '—';
  return (kopecks / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
}

export function fmtPhone(p: string) {
  const d = p.replace(/\D/g, '').slice(-10);
  if (d.length < 10) return p;
  return `+7 ${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6, 8)}-${d.slice(8)}`;
}

export function fmtTime(iso: string) {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Картинка, которую отдают только с токеном (фото документов) → адрес для <img> */
export async function authedImage(
  path: string, options?: { signal?: AbortSignal; allowedMimeTypes?: readonly string[] },
) {
  assertSandboxOrigin();
  const requestToken = token;
  // Keep cancellation active until the last byte is read. A photo request
  // without a component signal must also have a finite network deadline.
  const controller = new AbortController();
  const caller = options?.signal;
  const cancel = () => controller.abort();
  if (caller?.aborted) cancel();
  else caller?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 30_000);
  try {
    if (caller?.aborted) throw new ApiError(0, 'aborted', 'Загрузка фотографии отменена');
    const r = await fetch(API_URL + path, {
      headers: requestToken ? { authorization: `Bearer ${requestToken}` } : {},
      cache: 'no-store',
      signal: controller.signal,
    });
    // Private images can finish downloading after sign-out or account switch.
    if (token !== requestToken)
      throw new ApiError(409, 'session_changed', 'Сессия изменилась. Откройте фото снова.');
    if (r.status === 401 && requestToken) {
      setToken(null);
      window.dispatchEvent(new Event('traksos-auth-expired'));
      location.hash = '#/login';
    }
    if (!r.ok) throw new ApiError(r.status, 'image', 'Не удалось загрузить фото');
    const data = await r.blob();
    if (token !== requestToken)
      throw new ApiError(409, 'session_changed', 'Сессия изменилась. Откройте фото снова.');
    if (caller?.aborted)
      throw new ApiError(0, 'aborted', 'Загрузка фотографии отменена');
    if (controller.signal.aborted)
      throw new ApiError(0, 'network', 'Не удалось загрузить фото. Проверьте интернет.');
    if (options?.allowedMimeTypes && !options.allowedMimeTypes.includes(data.type))
      throw new ApiError(415, 'invalid_image_type', 'Неподдерживаемый формат фотографии');
    return URL.createObjectURL(data);
  } catch (error) {
    // Preserve the original HTTP error (including the current session's
    // 401, which intentionally clears its token above).
    if (error instanceof ApiError) throw error;
    if (token !== requestToken)
      throw new ApiError(409, 'session_changed', 'Сессия изменилась. Откройте фото снова.');
    if (caller?.aborted)
      throw new ApiError(0, 'aborted', 'Загрузка фотографии отменена');
    throw new ApiError(0, 'network', 'Не удалось загрузить фото. Проверьте интернет.');
  } finally {
    clearTimeout(timer);
    caller?.removeEventListener('abort', cancel);
  }
}

/** Сжать фото с камеры: по длинной стороне до 1600 px, JPEG — чтобы грузилось и по слабому интернету */
export function compressImage(file: File, max = 1600, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Не удалось обработать изображение');
        const initial = Math.min(1, max / Math.max(img.width, img.height));
        let scale = initial;
        let q = Math.min(0.90, Math.max(0.60, quality));
        let result = '';
        // Server accepts JSON up to 1 MB, base64 overhead included.
        // Target under 800k characters to leave space for request fields.
        for (let attempt = 0; attempt < 12; attempt++) {
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          result = canvas.toDataURL('image/jpeg', q);
          if (result.length <= 800_000) break;
          if (q > 0.63) q = Math.max(0.62, q - 0.10);
          else scale *= 0.79;
        }
        if (result.length > 800_000) throw new Error('Фотография слишком большая. Выберите другое фото.');
        resolve(result);
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось открыть фото'));
    };
    img.src = url;
  });
}
