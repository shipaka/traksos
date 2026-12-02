import {useEffect,useRef,useState} from 'react';
import {API_URL,getToken} from '../api.ts';
import {SERVICES} from '../dict.ts';
import {useMe,Field} from '../ui.tsx';
import {createConsultSpecialtyReviewPost} from './consultSpecialtyReviewTransport.ts';
import {leaseQuote,visibleQuote,formatConsultQuote,type QuoteLease,type QuoteContext} from './consultSpecialtyQuoteView.ts';
type Props={vehicleId:string|null};
const known=(id:unknown):id is string=>typeof id==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(id)&&id!=='consult'&&id!=='tow'&&Object.hasOwn(SERVICES,id);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
export function decodeConsultPreview(raw:unknown,vehicleId:string|null):string[]|null{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==5||r.kind!=='preview'||r.vehicleId!==vehicleId||!Array.isArray(r.specialties)||
    !r.specialties.length||r.specialties.length>100||!r.specialties.every(known)||new Set(r.specialties).size!==r.specialties.length||
    !uuid(r.clientOfferId)||!uuid(r.privacyOfferId)||r.clientOfferId===r.privacyOfferId)return null;
  return [...r.specialties];
}
const sandbox=()=>{try{return sessionStorage.getItem('traksos.sandboxMode')==='1';}catch{return true;}};
const foreground=()=>document.visibilityState==='visible'&&navigator.onLine;
/** Separate display-only preview in the actual Consult screen. No quote is
 * converted into the existing generic checkout, no payment or purchase. */
export function ConsultSpecialtyPricePreview({vehicleId}:Props){
  const {me}=useMe(),token=getToken();
  const identity=JSON.stringify([me?.id,me?.owner_id,me?.roles,vehicleId]);
  const current=useRef({me,vehicleId,identity,token});current.current={me,vehicleId,identity,token};
  const alive=useRef(false),epoch=useRef(0),running=useRef<AbortController|null>(null);
  const [scope,setScope]=useState<{identity:string;token:string|null}|null>(null);
  const [options,setOptions]=useState<string[]>([]),[selected,setSelected]=useState(''),[lease,setLease]=useState<QuoteLease|null>(null);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [,tick]=useState(0);
  function reset(){
    epoch.current++;running.current?.abort();running.current=null;setScope(null);setOptions([]);setSelected('');setLease(null);setBusy(false);setNotice('');
  }
  useEffect(()=>{
    alive.current=true;
    const visibility=()=>{if(!foreground())reset();};
    document.addEventListener('visibilitychange',visibility);
    for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,reset);
    const timer=setInterval(()=>tick(x=>x+1),500);
    return ()=>{alive.current=false;epoch.current++;running.current?.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visibility);
      for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,reset);};
  },[]);
  useEffect(()=>reset(),[identity,token]);
  const allowed=()=>{const c=current.current,m=c.me;return alive.current&&!!m&&m.roles.length===1&&
    ((m.roles[0]==='client'&&m.owner_id===null)||(m.roles[0]==='driver'&&uuid(m.owner_id)&&uuid(c.vehicleId)))&&
    (c.vehicleId===null||uuid(c.vehicleId))&&foreground()&&!!getToken()&&getToken()===c.token;};
  async function request(mode:'options'|'quote'){
    if(!allowed()||running.current)return;
    const c=current.current,startToken=c.token,serial=++epoch.current,controller=new AbortController();
    const live=()=>allowed()&&serial===epoch.current&&current.current.identity===c.identity&&getToken()===startToken;
    const post=createConsultSpecialtyReviewPost({origin:()=>location.origin,apiBase:()=>API_URL,sandbox,token:getToken,active:live,fetch:(u,i)=>fetch(u,i)});
    running.current=controller;setScope({identity:c.identity,token:startToken});setBusy(true);setLease(null);setNotice('');
    const started=Date.now(),mono=performance.now();
    try{
      if(mode==='options'){
        setOptions([]);setSelected('');
        const raw=await post('/api/consult/specialty/capability',{vehicleId:c.vehicleId},controller.signal);
        if(!live())return;
        const ids=decodeConsultPreview(raw,c.vehicleId);
        if(ids)setOptions(ids);else setNotice('Предварительные цены по специализациям пока недоступны.');
      }else if(c.me&&options.includes(selected)&&known(selected)){
        const context:QuoteContext={actorId:c.me.id,sessionMarker:String(serial),generation:String(serial),vehicleId:c.vehicleId,specialty:selected};
        const raw=await post('/api/consult/specialty/quote',{vehicleId:c.vehicleId,specialty:selected},controller.signal);
        if(!live())return;
        const next=leaseQuote(raw,context,started,Date.now(),mono,performance.now(),0);
        if(next)setLease(next);else setNotice('Предложение недоступно. Запросите актуальную стоимость.');
      }
    }finally{if(serial===epoch.current){running.current=null;setBusy(false);}}
  }
  if(!me||!allowed())return null;
  const matching=scope?.identity===identity&&scope.token===token;
  const quote=matching&&lease&&lease.quote.specialty===selected?visibleQuote(lease,lease.context,Date.now(),performance.now(),0):null;
  return <section className="card stack">
    <b>Предварительная стоимость по специализации</b>
    <span className="note">Отдельный просмотр предложения. Не меняет цену обычной консультации, не создаёт заявку и не принимает оплату.</span>
    <button className="btn ghost" type="button" disabled={busy} onClick={()=>void request('options')}>{busy&&!options.length?'Проверяем…':'Проверить доступные направления'}</button>
    {matching&&options.length>0&&<><Field label="Направление"><select className="field" disabled={busy} value={selected}
      onChange={e=>{epoch.current++;setLease(null);setNotice('');setSelected(e.target.value);}}>
      <option value="">Выберите направление</option>{options.map(id=><option key={id} value={id}>{SERVICES[id].name}</option>)}</select></Field>
      <button className="btn" type="button" disabled={busy||!selected} onClick={()=>void request('quote')}>{busy?'Запрашиваем…':'Узнать стоимость'}</button></>}
    {quote&&<div className="sum"><span>Предложение по телефону</span><b>{formatConsultQuote(quote.total)}</b></div>}
    {matching&&lease&&!quote&&<div className="banner warn" role="status">Срок предложения истёк. Запросите стоимость заново.</div>}
    {matching&&notice&&<div className="banner warn" role="status">{notice}</div>}
  </section>;
}
