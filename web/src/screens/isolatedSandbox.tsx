import { useEffect, useState } from 'react';
import { getSessionEpoch, setToken } from '../api.ts';

/** Same real TrakSOS application, opened on another origin/database. */
export function SandboxEnter() {
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const query = location.hash.split('?')[1] ?? '';
    const ticket = new URLSearchParams(query).get('ticket') ?? '';
    // Never retain a usable single-use credential in the browser URL/history.
    history.replaceState(null, '', location.pathname + location.search + '#/sandbox-enter');
    if (!ticket) { setError('Отсутствует приглашение в тестовый кабинет.'); return; }
    void fetch('/api/sandbox/exchange', {
      method: 'POST', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket }),
    }).then(async response => {
      const json = await response.json().catch(() => null);
      if (!response.ok || json?.sandbox !== true ||
          typeof json?.token !== 'string' || typeof json?.landing !== 'string')
        throw new Error(json?.message || 'Не удалось открыть изолированный тестовый кабинет');
      if (!active) return;
      // Per-origin local/session storage cannot reach production on another host.
      sessionStorage.setItem('traksos.sandboxMode', '1');
      // Only a signed admin handoff may become a sandbox supervisor.
      // Regular fictitious role tickets must never inherit that authority.
      if (json.role === 'admin') sessionStorage.setItem('traksos.sandboxSupervisorToken', json.token);
      else sessionStorage.removeItem('traksos.sandboxSupervisorToken');
      try { localStorage.setItem('traksos.mode',sandboxWorkspaceMode(json.role)); } catch { /* private mode */ }
      if (typeof json.returnUrl === 'string' && json.returnUrl.startsWith('https://'))
        sessionStorage.setItem('traksos.sandboxReturnUrl', json.returnUrl);
      else sessionStorage.removeItem('traksos.sandboxReturnUrl'); // Never reuse another ticket's back destination.
      setToken(json.token);
      location.replace(location.pathname + location.search + json.landing);
      location.reload();
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : 'Ошибка входа'); });
    return () => { active = false; };
  }, []);
  return <main className="stack" style={{maxWidth:650,margin:'36px auto',padding:20}}>
    <span className="pill accent">ИЗОЛИРОВАННЫЙ ТЕСТ</span>
    <h1>{error ? 'Не удалось открыть кабинет' : 'Открываем рабочий кабинет TrakSOS'}</h1>
    <p>{error || 'Используются настоящие экраны приложения и тестовая база. Настоящие клиенты и платежи не затрагиваются.'}</p>
  </main>;
}

/** HMAC-authorized sandbox mode is a navigation preference, never an ACL grant.
 * Keep it in sync with the role after a deep-link or a role switch, otherwise
 * generic #/menu would fall back to client and show the wrong legal offer. */
function sandboxWorkspaceMode(role:string) {
  if(role==='owner'||role==='driver'||role==='client')return 'client';
  if(role==='master'||role==='tow')return 'performer';
  if(role==='master_service'||role==='service')return 'service';
  return ['admin','moderator','courier','insurer','inspection'].includes(role)?role:'client';
}

const SANDBOX_ROLE_CHOICES = [
  ['client','Клиент'], ['owner','Владелец автопарка'],
  ['driver','Водитель'], ['master','Выездной мастер'],
  ['tow','Эвакуаторщик'], ['service','СТО / рембаза'],
  ['master_service','Мастер и СТО'], ['insurer','Страховой партнёр'],
  ['inspection','Техосмотр'], ['courier','Курьер'],
  ['moderator','Модератор'], ['admin','Администратор'],
] as const;

// Only a server-issued supervisor can select another fictional user.
export function inSandboxSession() {
  try { return sessionStorage.getItem('traksos.sandboxMode')==='1'; }
  catch { return false; }
}

export async function switchReviewRole(selectedRole:string) {
  const supervisorToken=sessionStorage.getItem('traksos.sandboxSupervisorToken');
  if(!inSandboxSession() || !supervisorToken)
    throw new Error('Откройте тестового администратора через основной сайт.');
  const epoch=getSessionEpoch(), hash=location.hash;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),12000);
  try {
    const response = await fetch('/api/sandbox/switch-role', {
      method: 'POST', cache: 'no-store', credentials: 'omit', redirect:'error', signal:controller.signal, referrerPolicy: 'no-referrer',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + supervisorToken },
      body: JSON.stringify({ role: selectedRole }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.sandbox !== true || data?.role !== selectedRole ||
        typeof data?.token !== 'string' || typeof data?.landing !== 'string' ||
        !data.landing.startsWith('#/'))
      throw new Error(data?.message || 'Не удалось открыть тестовый кабинет');
    if (epoch!==getSessionEpoch() || hash!==location.hash ||
        sessionStorage.getItem('traksos.sandboxSupervisorToken')!==supervisorToken)
      throw new Error('Сеанс изменился. Откройте кабинет повторно.');
    try { localStorage.setItem('traksos.mode',sandboxWorkspaceMode(data.role)); } catch { /* private mode */ }
    setToken(data.token);
    location.replace(location.pathname + location.search + data.landing);
    location.reload();
  } finally {clearTimeout(timer);}
}

export function SandboxModeBadge() {
  const [selectedRole, setSelectedRole] = useState<string>('client');
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState('');
  let active = false;
  let returnUrl = '';
  let supervisorToken = '';
  try {
    active = sessionStorage.getItem('traksos.sandboxMode') === '1';
    returnUrl = sessionStorage.getItem('traksos.sandboxReturnUrl') ?? '';
    supervisorToken = sessionStorage.getItem('traksos.sandboxSupervisorToken') ?? '';
  } catch { /* private mode */ }
  if (!active) return null;

  const changeRole = async () => {
    if (!supervisorToken || switching) return;
    setSwitching(true);
    setError('');
    try {
      await switchReviewRole(selectedRole);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка переключения');
      setSwitching(false);
    }
  };

  if (!supervisorToken) return returnUrl
    ? <a className="pill accent sandbox-test-badge" href={returnUrl}
        aria-label="Admin · Тест · Назад к выбору кабинетов" title="Назад к выбору кабинетов">
        Admin · Тест · ← Назад
      </a>
    : <span className="pill accent sandbox-test-badge">Тест</span>;
  return <div className="sandbox-supervisor-controls">
    <details className="sandbox-supervisor-badge">
    <summary className="pill accent sandbox-test-badge" aria-label="Admin · Тест · Переключить кабинет" title="Тестовые кабинеты">Admin · Тест</summary>
    <div className="sandbox-supervisor-menu">
      <label htmlFor="sandbox-switch-role">Открыть тестовый кабинет</label>
      <select id="sandbox-switch-role" value={selectedRole} disabled={switching}
        onChange={e => setSelectedRole(e.target.value)}>
        {SANDBOX_ROLE_CHOICES.map(([value,label]) =>
          <option value={value} key={value}>{label}</option>)}
      </select>
      <button type="button" onClick={changeRole} disabled={switching}>
        {switching ? 'Открываем…' : 'Перейти'}
      </button>
      {error && <span role="alert" className="sandbox-supervisor-error">{error}</span>}
      {returnUrl && <a href={returnUrl}>← К выбору кабинетов</a>}
    </div>
    </details>
    {returnUrl && <a className="sandbox-review-back" href={returnUrl}>← Назад</a>}
  </div>;
}
