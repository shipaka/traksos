import {useEffect,useRef,type ReactNode} from 'react';

/** Keep the approved native details menu; tolerate short mouse excursions
 * between its trigger and panel without treating touch as hover. */
export function AccountMenuDetails({children}:{children:ReactNode}) {
  const menu=useRef<HTMLDetailsElement>(null);
  const pending=useRef<number|null>(null);
  const cancel=()=>{
    if(pending.current!==null)window.clearTimeout(pending.current);
    pending.current=null;
  };
  const close=()=>{
    cancel();
    if(menu.current)menu.current.open=false;
  };
  const hasKeyboardFocus=(current:HTMLDetailsElement)=>{
    const active=document.activeElement;
    return active instanceof HTMLElement && current.contains(active) &&
      active.matches(':focus-visible');
  };
  useEffect(()=>{
    const current=menu.current;
    const nav=current?.querySelector<HTMLElement>('nav');
    const bar=current?.closest('.app')?.querySelector<HTMLElement>('.tabbar');
    if(!current||!nav||!bar)return;
    const fit=()=>{
      if(!current.open||!bar.getClientRects().length){
        nav.style.removeProperty('max-height');
        return;
      }
      const viewport=window.visualViewport;
      const bottom=viewport?viewport.offsetTop+viewport.height:window.innerHeight;
      const raised=bar.querySelector<HTMLElement>('.sosDot');
      const barTop=Math.min(bar.getBoundingClientRect().top,
        raised?.getBoundingClientRect().top??bottom);
      // The sticky header is below the fixed bar in the stacking order.
      // Keep every menu action in the scrollable area above that bar.
      const available=Math.max(0,Math.floor(Math.min(bottom,barTop)-nav.getBoundingClientRect().top-8));
      nav.style.maxHeight=`${Math.min(Math.floor(window.innerHeight*.65),550,available)}px`;
    };
    current.addEventListener('toggle',fit);
    window.addEventListener('resize',fit);
    window.addEventListener('scroll',fit,{capture:true,passive:true});
    window.visualViewport?.addEventListener('resize',fit);
    window.visualViewport?.addEventListener('scroll',fit);
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(fit);
    observer?.observe(bar);
    observer?.observe(current);
    fit();
    return ()=>{
      current.removeEventListener('toggle',fit);
      window.removeEventListener('resize',fit);
      window.removeEventListener('scroll',fit,true);
      window.visualViewport?.removeEventListener('resize',fit);
      window.visualViewport?.removeEventListener('scroll',fit);
      observer?.disconnect();
      nav.style.removeProperty('max-height');
    };
  },[]);
  useEffect(()=>{
    const outside=(event:PointerEvent)=>{
      if(menu.current?.open && event.target instanceof Node &&
        !menu.current.contains(event.target))close();
    };
    document.addEventListener('pointerdown',outside,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      cancel();
    };
  },[]);
  return <details ref={menu} className="account-menu"
    onPointerEnter={cancel}
    onFocus={cancel}
    onPointerLeave={event=>{
      if(event.pointerType!=='mouse' ||
        !window.matchMedia('(hover: hover) and (pointer: fine)').matches ||
        !event.currentTarget.open)return;
      cancel();
      pending.current=window.setTimeout(()=>{
        pending.current=null;
        const current=menu.current;
        if(current?.open && !current.matches(':hover') && !hasKeyboardFocus(current))current.open=false;
      },350);
    }}
    onToggle={()=>{if(!menu.current?.open)cancel();}}
    onBlur={event=>{
      if(event.relatedTarget instanceof Node &&
        !event.currentTarget.contains(event.relatedTarget))close();
    }}
    onKeyDown={event=>{
      if(event.key==='Escape' && event.currentTarget.open){
        close();
        event.currentTarget.querySelector('summary')?.focus();
        event.preventDefault();
      }
    }}
    onClick={event=>{
      // A same-route link or a button may not remount the shell.
      if(!(event.target instanceof Element))return;
      const action=event.target.closest('nav a,nav button');
      if(!action)return;
      const samePage=action instanceof HTMLAnchorElement&&
        action.getAttribute('href')===window.location.hash&&(!action.target||action.target==='_self')&&
        !event.defaultPrevented&&event.button===0&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey;
      close();
      if(samePage){
        event.preventDefault();
        event.currentTarget.querySelector<HTMLElement>(':scope > summary')?.focus({preventScroll:true});
      }
    }}>
    {children}
  </details>;
}
