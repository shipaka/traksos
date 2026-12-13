import {useLayoutEffect,useRef} from 'react';

type Props={
  busy:boolean;
  done:boolean;
  label:string;
  retryLabel:string;
  doneLabel:string;
  retry:boolean;
  onLoad:()=>void;
};

// Keep the same action in the tab order during loading and on an explicit retry.
export function MiniReportPagination({busy,done,label,retryLabel,doneLabel,retry,onLoad}:Props){
  const action=useRef<HTMLButtonElement>(null),end=useRef<HTMLParagraphElement>(null);
  const startedHere=useRef(false);
  useLayoutEffect(()=>{
    if(!done)return;
    if(startedHere.current&&document.activeElement===document.body){
      end.current?.focus({preventScroll:true});
      end.current?.scrollIntoView({block:'center',behavior:'instant'});
    }
    startedHere.current=false;
  },[done]);
  return <div aria-live="polite">
    {done?<p ref={end} tabIndex={-1} className="note">{doneLabel}</p>:
      <button type="button" ref={action} className="btn ghost" aria-disabled={busy} onClick={()=>{
        if(busy)return;
        startedHere.current=document.activeElement===action.current;
        onLoad();
      }}>{retry?retryLabel:label}</button>}
  </div>;
}
