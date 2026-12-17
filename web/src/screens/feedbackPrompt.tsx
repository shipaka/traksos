import { useEffect, useState } from 'react';
import { getSessionEpoch, getToken, post } from '../api.ts';

// Suppress repeated checks in this session. The server arbitrates between devices.
type Visit = { epoch: number; day: string };
let checked: Visit | undefined;
let inFlight: Visit | undefined;
let pending: Visit | undefined;
const inviteEvent = 'traksos-feedback-invitation';
// The root desk can contain a live SOS. The shop can contain a checkout.
// Invite only on explicitly non-transactional sections.
const pages = new Set(['garage', 'services', 'techbase', 'profile', 'help', 'tech', 'learn']);

export function FeedbackPrompt({page}: {page?: string}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (page===undefined || !pages.has(page) || !getToken()) return;
    const epoch = getSessionEpoch();
    const hash = location.hash;
    let alive = true;
    let dwelled = false;
    let timer: number | undefined;
    const sameAccount = () => getSessionEpoch() === epoch && !!getToken();
    const current = () => alive && sameAccount() && !document.hidden && location.hash === hash &&
      !document.querySelector('[role="alertdialog"], [aria-modal="true"], dialog[open]');
    const today = () => new Date().toISOString().slice(0, 10);
    const matches = (entry: Visit | undefined, day: string) => entry?.epoch === epoch && entry.day === day;
    const showPending = () => {
      if (!dwelled || !current() || !matches(pending, today())) return;
      pending = undefined;
      setVisible(true);
    };
    const check = async () => {
      if (!current()) return;
      dwelled = true;
      showPending();
      const day = today();
      if (matches(checked, day) || matches(inFlight, day)) return;
      const visit = { epoch, day };
      inFlight = visit;
      try {
        const response = await post<{show:boolean}>('/api/support/feedback-visit');
        if (!sameAccount() || today() !== day) return;
        checked = visit;
        if (response?.show === true) {
          // A route change or a hidden tab must not discard an already granted invite.
          // Keep it only for this account, day, and loaded page session.
          pending = visit;
          window.dispatchEvent(new Event(inviteEvent));
        }
      } catch {
        // An optional invitation must never block the current task.
      } finally {
        if (inFlight === visit) inFlight = undefined;
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      dwelled = false;
      if (current()) timer = window.setTimeout(check, 8000);
    };
    window.addEventListener(inviteEvent, showPending);
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener(inviteEvent, showPending);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [page]);
  if (!visible) return null;
  return <aside className="card stack" aria-label="Обратная связь"
    style={{margin:'12px auto',maxWidth:540,padding:16,boxSizing:'border-box'}}>
    <strong>Что можно улучшить в TrakSOS?</strong>
    <span>Расскажите, чего вам не хватило. Команда рассмотрит ваше предложение.</span>
    <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
      <a className="btn small" href="#/support/new?idea=1">Предложить улучшение</a>
      <button className="btn ghost small" type="button" onClick={()=>setVisible(false)}>Не сейчас</button>
    </div>
  </aside>;
}
