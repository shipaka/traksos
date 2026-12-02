import {useEffect,useMemo,useRef,useState} from 'react';
import {API_URL,getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {grantKey,type AdminTariffGrant} from './consultTariffAdminView.ts';
import {createConsultTariffPasswordFlow,TARIFF_PASSWORD_PATH,type PasswordPromptView} from './consultTariffPasswordFlow.ts';

function secureOrigin(){
  try{return location.protocol==='https:'&&new URL(API_URL||location.origin,location.origin).origin===location.origin&&
    sessionStorage.getItem('traksos.sandboxMode')!=='1';}catch{return false;}
}
/** Purpose-specific canonical-bearer POST: same-origin HTTPS only, no redirect,
 * no retries, no cookie auth, no response error data or credential logging. */
async function passwordPost(path:string,body:unknown):Promise<unknown>{
  const token=getToken();
  if(path!==TARIFF_PASSWORD_PATH||!token||!secureOrigin())return null;
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),30000);
  try{
    const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},
      body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',signal:abort.signal});
    if(!r.ok||getToken()!==token)return null;
    const value:unknown=await r.json();
    return !abort.signal.aborted&&getToken()===token&&secureOrigin()?value:null;
  }catch{return null;}finally{clearTimeout(timer);}
}
type Props=Readonly<{enabled?:boolean;grant:AdminTariffGrant|null;currentGrant:()=>AdminTariffGrant|null}>;
/** Mount only in the authenticated admin root. Pass confirm to S transport and
 * render prompt next to R panel. Parent must change generation on logout,
 * capability loss, foreground transition and same-account session renewal. */
export function useConsultTariffPasswordPrompt(props:Props){
  const {me}=useMe(),latest=useRef({props,me});latest.current={props,me};
  const alive=useRef(false),input=useRef<HTMLInputElement|null>(null);
  const [view,setView]=useState<PasswordPromptView|null>(null);
  function grant(){
    const {props:p,me:m}=latest.current,g=p.grant;
    return p.enabled===true&&g&&m?.id===g.actorId&&m.roles.length===1&&m.roles[0]==='admin'&&
      grantKey(g)===grantKey(p.currentGrant())&&!!getToken()?g:null;
  }
  const active=()=>alive.current&&secureOrigin()&&document.visibilityState==='visible'&&navigator.onLine&&!!grant();
  const flow=useMemo(()=>createConsultTariffPasswordFlow({currentGrant:grant,active,post:passwordPost,changed:v=>{
    if(input.current)input.current.value='';
    if(alive.current)setView(v);
  }},true),[]);
  const scope=grantKey(grant()),token=getToken();
  useEffect(()=>{
    alive.current=true;
    const cancel=()=>flow.cancel(),visibility=()=>{if(document.visibilityState!=='visible')cancel();};
    document.addEventListener('visibilitychange',visibility);
    for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,cancel);
    return ()=>{alive.current=false;flow.cancel();document.removeEventListener('visibilitychange',visibility);
      for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,cancel);};
  },[flow]);
  useEffect(()=>{flow.cancel();},[scope,token,flow]);
  const prompt=view&&scope?<section className="card stack" role="dialog" aria-label="Подтверждение решения по тарифу">
    <h3>Подтвердите пароль администратора</h3>
    <p>{view.decision==='approve'?'Утвердить':'Отозвать утверждение'} редакции №{view.review.settingsAuditId}.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();const p=input.current?.value??'';if(input.current)input.current.value='';void flow.submit(p);}}>
      <label className="stack">Текущий пароль<input ref={input} className="field" type="password" autoComplete="current-password" maxLength={128} required disabled={view.busy}/></label>
      <button type="submit" className="btn" disabled={view.busy}>{view.busy?'Проверяем пароль…':'Подтвердить решение'}</button>
      <button type="button" className="btn ghost" onClick={()=>flow.cancel()}>Отмена</button>
    </form>
    <span className="note">Пароль не сохраняется. Решение проверяется сервером отдельно.</span>
  </section>:null;
  return {confirm:flow.confirm,prompt,cancel:flow.cancel};
}
