import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { TrakBotChat } from './screens/trakbot.tsx';
import { TrakBotGuideMascot } from './trakbotGuideMascot.tsx';
import { TRAKBOT_OPEN_EVENT } from './trakbotEvents.ts';

/** A user-opened side assistant, never a popup on its own. No public-feed activity. */
export function TrakBotDock({ authenticated, showLauncher=true, inbox }: { authenticated: boolean; showLauncher?: boolean; inbox?:{count:number;delivered:boolean} }) {
  const unread=authenticated?(inbox?.count??0):0;
  const delivered=unread>0&&inbox?.delivered===true;
  const [open, setOpen] = useState(false);
  const shortcutRef = useRef<HTMLElement | null>(null);
  // A shortcut opens this single existing dock; it never creates another chat.
  useEffect(() => {
    const openExisting = (event: Event) => {
      shortcutRef.current = event.target instanceof HTMLElement ? event.target : null;
      setOpen(true);
    };
    window.addEventListener(TRAKBOT_OPEN_EVENT, openExisting);
    return () => window.removeEventListener(TRAKBOT_OPEN_EVENT, openExisting);
  }, []);
  const [inputFocused, setInputFocused] = useState(false);
  const [visibleViewport, setVisibleViewport] = useState({ height: 700, width: 390, rightInset: 0, bottomInset: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openedRef = useRef(false);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelBlurTimer = () => {
    if (blurTimerRef.current !== null) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  };
  useEffect(() => () => {
    if (blurTimerRef.current !== null) clearTimeout(blurTimerRef.current);
  }, []);

  const dismiss = () => {
    cancelBlurTimer();
    shortcutRef.current = null;
    setOpen(false);
    setInputFocused(false);
  };
  const close = () => {
    const shortcut = shortcutRef.current;
    const closedMenu = shortcut?.closest('details:not([open])');
    const opener = closedMenu ? closedMenu.querySelector('summary') : shortcut;
    dismiss();
    (opener?.isConnected ? opener : triggerRef.current)?.focus();
  };
  // Android WebView can leave the layout viewport taller than the visible area
  // when the soft keyboard opens. Use visualViewport to anchor a compact panel
  // above the keyboard, without hiding the send field or covering the full app.
  useEffect(() => {
    if (!open) return;
    const update = () => {
      const view = window.visualViewport;
      const height = view?.height ?? window.innerHeight;
      const width = view?.width ?? window.innerWidth;
      // Layout viewport may be 12px wider than Android's visible 320px area.
      // Compensate the actual difference rather than hiding the overflow.
      const rightInset = view ? Math.max(0, window.innerWidth - (view.offsetLeft + view.width)) : 0;
      const inset = view ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0;
      setVisibleViewport({
        height: Math.max(180, Math.round(height)),
        width: Math.max(240, Math.round(width)),
        rightInset: Math.max(0, Math.round(rightInset)),
        bottomInset: Math.max(0, Math.round(inset)),
      });
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close(); }
    };
    const navigation = () => dismiss();
    document.addEventListener('keydown', escape);
    window.addEventListener('hashchange', navigation);
    if (!openedRef.current) { closeRef.current?.focus(); openedRef.current = true; }
    return () => {
      document.removeEventListener('keydown', escape);
      window.removeEventListener('hashchange', navigation);
      openedRef.current = false;
    };
  }, [open]);

  return (
    <aside className={'trakbot-dock' + (open && (inputFocused || visibleViewport.bottomInset > 120) ? ' trakbot-dock--editing' : '')}
      aria-label="Помощник TrakBot"
      style={{
        '--trakbot-visible-height': visibleViewport.height + 'px',
        '--trakbot-visible-width': visibleViewport.width + 'px',
        '--trakbot-layout-right-inset': visibleViewport.rightInset + 'px',
        '--trakbot-keyboard-inset': visibleViewport.bottomInset + 'px',
      } as CSSProperties}
      onFocusCapture={(event) => {
        if ((event.target as HTMLElement).matches('.trakbot-dialog .compose input')) {
          cancelBlurTimer();
          setInputFocused(true);
        }
      }}
      onBlurCapture={(event) => {
        if (!(event.target as HTMLElement).matches('.trakbot-dialog .compose input')) return;
        if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget as Node)) return;
        // Android touch can blur inputs with relatedTarget=null on pointerdown.
        // Defer moving the dock until after the click/submit sequence completes.
        cancelBlurTimer();
        blurTimerRef.current = setTimeout(() => {
          blurTimerRef.current = null;
          if (!(document.activeElement as HTMLElement | null)?.matches('.trakbot-dialog .compose input')) {
            setInputFocused(false);
          }
        }, 220);
      }}>
      {authenticated&&<span className="trakbot-dock-mail-announcement" role="status" aria-atomic="true">{delivered?'TrakBot: почту привёз.':''}</span>}
      {open && <div className={'trakbot-dock-panel' + (!authenticated ? ' trakbot-dock-panel--guest' : '')}
        role="dialog" aria-label="TrakBot — личный помощник" aria-modal="false">
        <header className="trakbot-dock-head">
          <div className="trakbot-dock-brand"><TrakBotGuideMascot pose="smile" size="small" />
            <span><b>TrakBot</b><small>Технический помощник TrakSOS</small></span></div>
          <button ref={closeRef} type="button" className="trakbot-dock-close" onClick={close} aria-label="Закрыть TrakBot">×</button>
        </header>
        {authenticated ? <>
          {unread>0&&<div className="trakbot-dock-mail">
            {delivered&&<b>Почту привёз!</b>}
            <a href="#/notifications" onClick={dismiss}>Открыть уведомления <span aria-hidden="true">({unread>99?'99+':unread})</span></a>
          </div>}
          <TrakBotChat compact onNavigate={dismiss} onComposerSubmit={() => setInputFocused(false)} />
        </> :
          <div className="trakbot-dock-guest">
            <div className="trakbot-dock-guest-mascot">
              <TrakBotGuideMascot pose="smile" size="small" />
              <p><b>Привет! Я TrakBot.</b>
                <span>Помощник TrakSOS. Хочешь познакомиться? Войди или зарегистрируйся.</span>
              </p>
            </div>
            <nav aria-label="Вход и регистрация">
              <a href="#/login" onClick={dismiss}>Войти</a>
              <a href="#/register" onClick={dismiss}>Зарегистрироваться</a>
            </nav>
          </div>}
      </div>}
      {showLauncher&&<button ref={triggerRef} type="button" className="trakbot-dock-launcher"
        aria-label={open ? 'Закрыть TrakBot' : 'Открыть TrakBot'} aria-expanded={open} aria-description={unread>0?`Непрочитанных уведомлений: ${unread}`:undefined}
        onClick={() => { if (open) close(); else setOpen(true); }}>
        {/* The launcher is a stable control, not a chat reaction. Keep the HQ greeting crop in both states. */}
        <TrakBotGuideMascot pose={open?'smile':'idle'} size="small" ambient={!open} />
        {unread>0&&<span className="trakbot-dock-unread" data-new-mail={delivered} aria-hidden="true">{unread>99?'99+':unread}</span>}
        <span className="trakbot-dock-label">{open ? 'Закрыть' : authenticated ? 'TrakBot' : 'Наш ИИ-помощник'}</span>
      </button>}
    </aside>
  );
}
