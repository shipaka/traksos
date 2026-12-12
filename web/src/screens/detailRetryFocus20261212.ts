import {useLayoutEffect,useRef} from 'react';

/** Resume at the title only after a focused, explicit retry restores the card. */
export function useDetailRetryFocus(scope:string,pending:boolean,ready:boolean,failed:boolean){
  const origin=useRef<{scope:string;button:HTMLButtonElement}|null>(null);
  const title=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    const saved=origin.current;
    if(!saved)return;
    if(saved.scope!==scope){origin.current=null;return;}
    if(pending||(!ready&&!failed))return;
    origin.current=null;
    if(!ready&&failed&&document.activeElement===saved.button){
      saved.button.scrollIntoView({block:'center',behavior:'instant'});
      return;
    }
    if(!ready||document.activeElement!==document.body||saved.button.isConnected)return;
    const target=title.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
  },[scope,pending,ready,failed]);
  return {title,remember(button:HTMLButtonElement){
    origin.current=document.activeElement===button?{scope,button}:null;
  }};
}
