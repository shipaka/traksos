import {useLayoutEffect,useRef,useState} from 'react';
import {api,getToken,onEvent} from '../api.ts';
import {CustomerSuppliedPartsPanel} from './CustomerSuppliedPartsPanel.tsx';
import {validPartsId} from './customerSuppliedPartsView.ts';

type Props={accountId:string;orderId:string;role:'client'|'performer';routeAvailable:boolean;preview:boolean};
export function CustomerSuppliedPartsEntry(p:Props){
  if(p.preview!==false||p.routeAvailable!==true||!validPartsId(p.accountId)||!validPartsId(p.orderId))return null;
  return <Entry key={p.accountId+':'+p.orderId+':'+p.role} {...p}/>;
}
function Entry({orderId,role}:Props){
  const token=useRef(getToken());
  const live=useRef(false),revoked=useRef(false),serial=useRef(0);
  const pending=useRef<AbortController|null>(null);
  const [cap,setCap]=useState(false);
  const current=()=>live.current&&!revoked.current&&!!token.current&&token.current===getToken()&&!document.hidden&&navigator.onLine!==false;
  useLayoutEffect(()=>{
    live.current=true;
    const clear=()=>{serial.current++;pending.current?.abort();pending.current=null;setCap(false);};
    const check=()=>{
      clear();if(!current())return;
      const n=serial.current,c=new AbortController();pending.current=c;
      void api<unknown>('GET','/api/orders/'+orderId+'/customer-parts/capability',undefined,{signal:c.signal}).then(raw=>{
        if(!current()||n!==serial.current||c.signal.aborted||!raw||typeof raw!=='object'||Array.isArray(raw))return;
        const v=raw as Record<string,unknown>;
        if(Object.keys(v).length===3&&v.available===true&&v.photosAvailable===true&&v.role===role)setCap(true);
      }).catch(()=>{}).finally(()=>{if(pending.current===c)pending.current=null;});
    };
    const invalidate=()=>{revoked.current=true;clear();};
    const visibility=()=>{if(document.hidden)clear();else check();};
    const auth=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    auth.forEach(e=>window.addEventListener(e,invalidate));
    window.addEventListener('offline',clear);window.addEventListener('online',check);
    document.addEventListener('visibilitychange',visibility);
    const stop=onEvent((e:any)=>{if(e.type==='order'&&e.orderId===orderId)check();});
    check();
    return ()=>{
      live.current=false;serial.current++;pending.current?.abort();pending.current=null;stop();
      auth.forEach(e=>window.removeEventListener(e,invalidate));
      window.removeEventListener('offline',clear);window.removeEventListener('online',check);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[orderId,role]);
  if(!cap||!current())return null;
  return <CustomerSuppliedPartsPanel accountId={arguments[0].accountId} orderId={orderId} role={role} available={true} photosAvailable={true}/>;
}
