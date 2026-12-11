import {useEffect,useLayoutEffect,useRef} from 'react';

/** Rejoin the same read-only queue after its rows are removed for a fresh read.
 * Only take over after a tracked control disappears; any later direct focus
 * movement cancels the handoff. No row or action survives an unconfirmed read. */
export function useQueueRefreshFocus(key:string,kind:string,loading:boolean,failed:boolean){
  const host=useRef<HTMLDivElement>(null);
  const scope=useRef(key);
  scope.current=key;
  const last=useRef<{key:string;href:string|null;node:HTMLElement}|null>(null);
  const intermediate=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    const remember=(e:FocusEvent)=>{
      const active=e.target;
      if(active===intermediate.current)return;
      intermediate.current=null;
      const node=active instanceof HTMLElement
        ? active.closest<HTMLElement>('[data-refresh-row="'+kind+'"],[data-refresh-retry="'+kind+'"]')
        :null;
      last.current=node&&host.current?.contains(node)
        ? {key:scope.current,href:node.getAttribute('href'),node}
        :null;
    };
    document.addEventListener('focusin',remember);
    return ()=>document.removeEventListener('focusin',remember);
  },[kind]);
  useLayoutEffect(()=>{
    const saved=last.current, active=document.activeElement;
    if(!saved||saved.key!==key){last.current=null;intermediate.current=null;return;}
    if(saved.node.isConnected||!host.current)return;
    if(active!==document.body&&active!==intermediate.current)return;
    const summary=host.current.querySelector<HTMLElement>('[data-refresh-status="'+kind+'"]');
    if(loading){
      if(intermediate.current||!summary)return;
      intermediate.current=summary;
      summary.focus({preventScroll:true});
      summary.scrollIntoView({block:'center',behavior:'instant'});
      return;
    }
    const row=saved.href&&!failed
      ? Array.from(host.current.querySelectorAll<HTMLElement>('[data-refresh-row="'+kind+'"]')).find(el=>el.getAttribute('href')===saved.href)
      :null;
    const retry=failed?host.current.querySelector<HTMLElement>('[data-refresh-retry="'+kind+'"]'):null;
    const target=row??retry??summary;
    last.current=null;intermediate.current=null;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
  });
  return host;
}
