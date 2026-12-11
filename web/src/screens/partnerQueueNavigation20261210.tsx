import {useLayoutEffect,useRef,type RefObject} from 'react';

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
  return <nav className="row" aria-label={label}>
    <button type="button" className="btn ghost small" disabled={page<=1} onClick={e=>move(page-1,e.currentTarget)}>Назад</button>
    <span role="status" tabIndex={-1} ref={status}>{pages===null?`Страница ${page} · всего страниц пока не подтверждено`:`Страница ${page} из ${pages} · Всего: ${total}`}</span>
    <button type="button" className="btn ghost small" disabled={pages===null||page>=pages} onClick={e=>move(page+1,e.currentTarget)}>Далее</button>
    {pages!==null&&page>pages&&<button type="button" className="btn ghost small" onClick={e=>move(pages,e.currentTarget)}>К последней странице</button>}
  </nav>;
}
