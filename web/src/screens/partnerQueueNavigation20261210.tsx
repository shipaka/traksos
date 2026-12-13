import {useLayoutEffect,useRef,type RefObject} from 'react';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';

export type QueueReturnFocus={key:string;href:string};
/** Restore only the recorded row of a freshly read queue, or the queue heading
 * if that row disappeared. A newer interaction always takes precedence. */
export function useReturnedQueueFocus(host:RefObject<HTMLElement|null>,pending:QueueReturnFocus|null,
  key:string,ready:boolean,clear:()=>void){
  const interrupted=useRef(false);
  useLayoutEffect(()=>{
    interrupted.current=false;
    if(!pending)return;
    const stop=()=>{interrupted.current=true;};
    const gestures=['focusin','pointerdown','keydown','visibilitychange'] as const;
    for(const gesture of gestures)document.addEventListener(gesture,stop,true);
    return ()=>{for(const gesture of gestures)document.removeEventListener(gesture,stop,true);};
  },[pending]);
  useLayoutEffect(()=>{
    if(!pending)return;
    if(pending.key!==key){clear();return;}
    if(!ready)return;
    clear();
    if(interrupted.current||document.activeElement!==document.body||!navigator.onLine||document.visibilityState!=='visible')return;
    const rows=host.current?.querySelectorAll<HTMLAnchorElement>('a[href]');
    const match=Array.from(rows??[]).find(a=>a.getAttribute('href')===pending.href&&a.getClientRects().length>0);
    const target=match??host.current?.querySelector<HTMLElement>('[data-queue-return-heading]');
    if(!target?.isConnected)return;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center',behavior:'instant'});
    keepQueueControlVisible(target);
  },[host,pending,key,ready,clear]);
}


// Keep recovery controls outside the result that is replaced on each GET.
export function useQueuePageFocus(key:string,page:number,ready:boolean){
  const status=useRef<HTMLSpanElement>(null);
  const pending=useRef<{key:string;page:number;origin:HTMLElement}|null>(null);
  useLayoutEffect(()=>{
    const p=pending.current;
    if(!p)return;
    if(p.key!==key||p.page!==page){pending.current=null;return;}
    if(!ready)return;
    pending.current=null;
    if(document.activeElement===document.body||document.activeElement===p.origin)status.current?.focus();
  },[key,page,ready]);
  return {status,remember:(target:number,origin:HTMLElement)=>{pending.current={key,page:target,origin};}};
}
export function PartnerQueueNavigation({label,page,pages,total,status,move}:{
  label:string;page:number;pages:number|null;total:number|null;status:RefObject<HTMLSpanElement|null>;
  move:(page:number,origin:HTMLElement)=>void;
}){
  if(pages===null&&page===1)return null;
  const outOfRange=pages!==null&&page>pages;
  return <nav className="row" aria-label={label}>
    <button type="button" className="btn ghost small" disabled={page<=1} onClick={e=>move(page-1,e.currentTarget)}>Назад</button>
    <span role="status" tabIndex={-1} ref={status}>{pages===null?`Страница ${page} · всего страниц пока не подтверждено`:outOfRange?`Найдено: ${total} · Страница ${page} больше недоступна. Последняя доступная: ${pages}.`:`Страница ${page} из ${pages} · Всего: ${total}`}</span>
    <button type="button" className="btn ghost small" disabled={pages===null||page>=pages} onClick={e=>move(page+1,e.currentTarget)}>Далее</button>
    {outOfRange&&<button type="button" className="btn ghost small" onClick={e=>move(pages,e.currentTarget)}>К последней странице</button>}
  </nav>;
}
