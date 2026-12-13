import {createContext,useContext,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {PartnerNetworkMap} from './PartnerNetworkMap20261123.tsx';
import {readPartnerMapReturn} from './partnerMapReturn20261210.ts';

const GuestPartnerMapContext=createContext({
  open:false,
  show:(_opener:HTMLButtonElement)=>{},
});
export const useGuestPartnerMap=()=>useContext(GuestPartnerMapContext);

/** The guest shell may be replaced at 900px. Keep the live map outside it. */
export function GuestPartnerMapScope({children}:{children:ReactNode}){
  const [open,setOpen]=useState(()=>!!readPartnerMapReturn());
  const background=useRef<HTMLDivElement>(null);
  const opener=useRef<HTMLButtonElement|null>(null);
  const restoreFocus=useRef(open);
  // A quick Back can land on the same still-mounted guest scope before
  // React commits the intervening auth route. Consume the history cue then too.
  useEffect(()=>{
    const resume=()=>{
      if(!readPartnerMapReturn())return;
      restoreFocus.current=true;
      setOpen(true);
    };
    window.addEventListener('popstate',resume);
    return ()=>window.removeEventListener('popstate',resume);
  },[]);
  useLayoutEffect(()=>{
    if(open||!restoreFocus.current)return;
    restoreFocus.current=false;
    const original=opener.current;
    opener.current=null;
    const target=original?.isConnected&&original.getClientRects().length
      ?original:background.current?.querySelector<HTMLButtonElement>('[data-guest-partner-map-primary]');
    target?.focus();
  },[open]);
  return <GuestPartnerMapContext.Provider value={{open,show(button){
    opener.current=button;
    restoreFocus.current=true;
    setOpen(true);
  }}}>
    <div ref={background} style={{display:'contents'}} inert={open||undefined} aria-hidden={open||undefined}>{children}</div>
    {open&&<PartnerNetworkMap onClose={()=>setOpen(false)}/>}
  </GuestPartnerMapContext.Provider>;
}
