import {useEffect,useLayoutEffect,useRef,useState,type MouseEvent} from 'react';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';

/** Explicit reads own one keyboard focus handoff; automatic refreshes own none. */
export function useExplicitQueueRetry(scope:string,pending:boolean,ready:boolean,failed:boolean,
  reload:()=>void,target:()=>HTMLElement|null){
  const flight=useRef<{scope:string;button:HTMLButtonElement;handoff:boolean;started:boolean}|null>(null);
  const [activeScope,setActiveScope]=useState<string|null>(null);
  useEffect(()=>{
    const cancel=(e:FocusEvent)=>{
      const p=flight.current;
      if(p&&e.target!==p.button)p.handoff=false;
    };
    document.addEventListener('focusin',cancel);
    return ()=>document.removeEventListener('focusin',cancel);
  },[]);
  useLayoutEffect(()=>{
    const p=flight.current;
    if(!p)return;
    if(p.scope!==scope){flight.current=null;setActiveScope(null);return;}
    if(pending){p.started=true;return;}
    if(!p.started||(!ready&&!failed))return;
    flight.current=null;
    setActiveScope(null);
    const focused=document.activeElement;
    if(!p.handoff||(focused!==p.button&&
       !(focused===document.body&&!p.button.isConnected)))return;
    const dest=ready?target():p.button;
    if(!dest?.isConnected||!dest.getClientRects().length)return;
    dest.focus({preventScroll:true});
    dest.scrollIntoView({block:'center',behavior:'instant'});
    keepQueueControlVisible(dest);
  },[scope,pending,ready,failed,target]);
  return {retrying:activeScope===scope,retry:(event:MouseEvent<HTMLButtonElement>)=>{
    if(pending||flight.current?.scope===scope)return;
    const button=event.currentTarget;
    flight.current={scope,button,handoff:event.detail===0&&document.activeElement===button,started:false};
    setActiveScope(scope);
    reload();
  }};
}
