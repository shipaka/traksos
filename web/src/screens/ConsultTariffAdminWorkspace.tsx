import {useEffect,useMemo,useRef} from 'react';
import {getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {grantKey,type AdminTariffGrant} from './consultTariffAdminView.ts';
import {ConsultTariffAdminPanel} from './ConsultTariffAdminPanel.tsx';
import {useConsultTariffPasswordPrompt,consultTariffBrowserPost,consultTariffSecureOrigin} from './ConsultTariffPasswordPrompt.tsx';
import {createConsultTariffAdminTransport} from './consultTariffAdminTransport.ts';
type Props=Readonly<{enabled?:boolean;grant:AdminTariffGrant|null;currentGrant:()=>AdminTariffGrant|null}>;
/** Unmounted candidate. Parent owns canonical capability and its generation
 * (including same-account relogin). Never derive privileged grant from UI role. */
export function ConsultTariffAdminWorkspace(props:Props){
  const {me}=useMe(),latest=useRef({props,me});latest.current={props,me};
  const alive=useRef(false),epoch=useRef(0);
  const scoped=():AdminTariffGrant|null=>{
    const {props:p,me:m}=latest.current,g=p.grant,key=grantKey(g);
    if(!alive.current||p.enabled!==true||!g||!key||key!==grantKey(p.currentGrant())||!m||m.id!==g.actorId||
       m.roles.length!==1||m.roles[0]!=='admin'||!getToken()||!consultTariffSecureOrigin()||
       document.visibilityState!=='visible'||!navigator.onLine)return null;
    return {...g,generation:JSON.stringify([g.generation,epoch.current])};
  };
  const password=useConsultTariffPasswordPrompt(props);
  const confirmRef=useRef(password.confirm);confirmRef.current=password.confirm;
  const transport=useMemo(()=>createConsultTariffAdminTransport({currentGrant:scoped,active:()=>!!scoped(),
    post:consultTariffBrowserPost,confirm:(r,d)=>confirmRef.current(r,d)},true),[]);
  const scope=grantKey(props.grant),token=getToken();
  useEffect(()=>{
    alive.current=true;
    const reset=()=>{epoch.current++;transport.invalidate();password.cancel();};
    const visibility=()=>{if(document.visibilityState!=='visible')reset();};
    document.addEventListener('visibilitychange',visibility);
    for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,reset);
    return ()=>{alive.current=false;reset();document.removeEventListener('visibilitychange',visibility);
      for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,reset);};
  },[transport,password.cancel]);
  useEffect(()=>{epoch.current++;transport.invalidate();password.cancel();},[scope,token,props.enabled,transport,password.cancel]);
  if(props.enabled!==true||!props.grant||!scope||!consultTariffSecureOrigin())return null;
  return <div className="stack">
    <ConsultTariffAdminPanel enabled grant={props.grant} currentGrant={props.currentGrant} read={transport.read} decide={transport.decide}/>
    {password.prompt}
  </div>;
}
