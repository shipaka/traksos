import {useEffect, useRef, useState} from 'react';
import {go} from '../ui.tsx';
import {getToken} from '../api.ts';
import {hasWorkContext} from './performerWorkReturn.ts';
import {Work} from './performer.tsx';
import {Order} from './order.tsx';
import './performerOrderWindow.css';

// Track only an actual transition from the performer's own work routes.
let origin:{orderId:string;path:string;token:string|null;scroll:number}|null=null;
if(typeof window!=='undefined')window.addEventListener('hashchange',event=>{
  const from=new URL(event.oldURL).hash, to=new URL(event.newURL).hash;
  const next=to.match(/^#\/order\/([^/?]+)/);
  if(next&&/^#\/work(?:\/jobs)?(?:\?.*)?$/.test(from)){
    origin={orderId:next[1],path:from.slice(2),token:getToken(),scroll:window.scrollY};
  }else if(!next||origin?.orderId!==next[1])origin=null;
});
function restoreWorkPosition(path:string,orderId:string,scroll:number){
  const token=getToken();
  const restore=()=>{
    if(location.hash!=='#/'+path||getToken()!==token)return true;
    const link=Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]')).find(a=>a.getAttribute('href')==='#/order/'+orderId);
    if(!link)return false;
    window.scrollTo(0,scroll);link.focus({preventScroll:true});
    if(link.getBoundingClientRect().bottom<0||link.getBoundingClientRect().top>window.innerHeight)link.scrollIntoView({block:'center'});
    return true;
  };
  window.setTimeout(()=>{
    if(restore())return;
    const observer=new MutationObserver(()=>{if(restore())observer.disconnect();});
    observer.observe(document.body,{childList:true,subtree:true});
    window.setTimeout(()=>observer.disconnect(),5000);
  },50);
}
/**
 * Approved 18 Nov desktop work pattern: keep the real dashboard visible behind a
 * compact order window, with working (not copied/demo) Order actions and data.
 * The Android/mobile view remains full-screen.
 */
export function PerformerOrderWindow({id,initialTab='order'}:{id:string;initialTab?:'order'|'client'|'finance'|'chat'|'history'|'vehicle'}) {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 899px)').matches);
  const closeOrder=()=>{
    const source=origin?.orderId===id&&origin.token===getToken()?origin:null;
    const contextual=hasWorkContext(id);
    if(source)go(source.path);else go('work');
    if(source&&!contextual)restoreWorkPosition(source.path,id,source.scroll);
  };
  useEffect(() => {
    const mq=window.matchMedia('(max-width: 899px)');
    const sync=()=>setCompact(mq.matches);
    mq.addEventListener('change',sync);
    return ()=>mq.removeEventListener('change',sync);
  },[]);
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const desktop = window.matchMedia('(min-width: 900px)');
    if (compact || !desktop.matches) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow='hidden';
    close.current?.focus();
    const onKey = (event:KeyboardEvent)=>{
      if (event.defaultPrevented||document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeOrder();
        return;
      }
      if (event.key !== 'Tab') return;
      const nodes=Array.from(panel.current?.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])'
      )??[]).filter(n=>n.getClientRects().length>0);
      if(!nodes.length) return;
      const first=nodes[0],last=nodes[nodes.length-1];
      if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',onKey);
    return ()=>{
      document.removeEventListener('keydown',onKey);
      document.body.style.overflow=previousOverflow;
      if(previous?.isConnected) previous.focus();
    };
  },[id,compact]);
  // Android / narrow screen: never create a hidden desktop dashboard, GPS watcher
  // or inaccessible modal. Render the original order directly with live actions.
  if (compact) return <Order id={id} initialTab={initialTab}/>;
  return <div className="performer-order-workspace">
    <div className="performer-order-desk" aria-hidden="true"><Work background/></div>
    <div className="performer-order-shade" aria-hidden="true" onClick={closeOrder}/>
    <section ref={panel} className="performer-order-window" role="dialog"
      aria-modal="true" aria-labelledby="performer-order-dialog-heading">
      <header className="performer-order-window-top">
        <div><small>TrakSos · рабочее место</small>
          <h2 id="performer-order-dialog-heading">Карточка заявки</h2></div>
        <button ref={close} type="button" className="btn ghost small"
          onClick={closeOrder} aria-label="Закрыть заявку и вернуться к рабочему списку">
          Закрыть ✕
        </button>
      </header>
      <Order id={id} initialTab={initialTab}/>
    </section>
  </div>;
}
