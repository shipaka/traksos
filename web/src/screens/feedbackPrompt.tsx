import { useEffect, useState } from 'react';
import { getSessionEpoch, getToken, post } from '../api.ts';

// Suppress repeated checks in this session. The server arbitrates between devices.
let checked: { epoch: number; day: string } | undefined;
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
    let timer: number | undefined;
    const current = () => alive && !document.hidden && location.hash === hash &&
      !document.querySelector('[role="alertdialog"], [aria-modal="true"], dialog[open]') &&
      getSessionEpoch() === epoch && !!getToken();
    const check = async () => {
      const day = new Date().toISOString().slice(0, 10);
      if (!current() || (checked?.epoch === epoch && checked.day === day)) return;
      try {
        const response = await post<{show:boolean}>('/api/support/feedback-visit');
        if (!current()) return;
        checked = { epoch, day };
        if (response?.show === true) setVisible(true);
      } catch {
        // An optional invitation must never block the current task.
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      if (current()) timer = window.setTimeout(check, 8000);
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      alive = false;
      window.clearTimeout(timer);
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
