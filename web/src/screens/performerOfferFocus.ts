import {useEffect,useLayoutEffect,useRef,type RefObject} from 'react';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';

/** Only restore keyboard context when a focused offer/retry was removed by
 * a read result. Moving to a different pane, pressing elsewhere or leaving
 * the window invalidates that context. Never submits or retries a request. */
export function usePerformerOfferFocus(root:RefObject<HTMLElement|null>,failed:boolean){
  const tracked=useRef<{node:Element;isRetry:boolean}|null>(null);
  useEffect(()=>{
    const onFocus=(event:FocusEvent)=>{
      const node=event.target;
      const marker=node instanceof Element?node.closest('[data-performer-offer-focus]'):null;
      tracked.current=marker&&root.current?.contains(marker)&&node instanceof Element
        ?{node,isRetry:marker.getAttribute('data-performer-offer-focus')==='retry'}:null;
    };
    const onPointer=(event:PointerEvent)=>{
      if(!(event.target instanceof Node)||!tracked.current?.node.contains(event.target))tracked.current=null;
    };
    const clear=()=>{tracked.current=null;};
    document.addEventListener('focusin',onFocus);
    document.addEventListener('pointerdown',onPointer,true);
    window.addEventListener('blur',clear);
    return ()=>{
      document.removeEventListener('focusin',onFocus);
      document.removeEventListener('pointerdown',onPointer,true);
      window.removeEventListener('blur',clear);
      clear();
    };
  },[root]);

  useLayoutEffect(()=>{
    const before=tracked.current;
    if(!before||before.node.isConnected||document.activeElement!==document.body)return;
    tracked.current=null;
    const target=failed
      ?root.current?.querySelector<HTMLElement>('[data-performer-offer-focus="retry"]')
      :before.isRetry
        ?root.current?.querySelector<HTMLElement>('[data-performer-offer-result]')
          ??root.current?.querySelector<HTMLElement>('[data-performer-offer-fallback]')
        :null;
    if(!target||!target.getClientRects().length)return;
    target.focus({preventScroll:true});
    keepQueueControlVisible(target);
  });
}
