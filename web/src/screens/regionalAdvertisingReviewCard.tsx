import {useLayoutEffect,useRef,useState} from 'react';
import {ApiError,get,getToken} from '../api.ts';
import {SERVICES} from '../dict.ts';
import {decodeRegionalAdvertising,regionalAdvertisingCanApply,regionalAdvertisingCurrent,REGIONAL_ADVERTISING_LABELS,
  type RegionalAdvertisingCapability,type RegionalAdvertisingView} from './regionalAdvertisingReviewView.ts';

type State={kind:'idle'|'loading'|'unavailable'|'denied'|'limited'|'error'|'expired'}|
  {kind:'report';report:RegionalAdvertisingView};
const path='/api/admin/regional-demand/advertising-review';
const visible=()=>document.visibilityState==='visible'&&navigator.onLine;

// Parent must provide a live, explicitly authorized fixed-release descriptor.
// Never derive capability from a role string, local storage or point filters.
export function RegionalAdvertisingReviewCard({capability}:{capability?:RegionalAdvertisingCapability|null}){
  if(!capability?.scopeKey||!capability.releaseId||!capability.sessionToken||
    capability.sessionToken!==getToken())return null;
  const s=capability.scope;
  return <BoundCard key={JSON.stringify([capability.scopeKey,capability.sessionToken,capability.releaseId,s.regionId,s.service,s.from,s.to])}
    capability={capability}/>;
}
function BoundCard({capability}:{capability:RegionalAdvertisingCapability}){
  const [state,setState]=useState<State>({kind:'idle'});
  const [foreground,setForeground]=useState(visible);
  const generation=useRef(0),busy=useRef(false),revoked=useRef(false);
  const alive=useRef(false),network=useRef(true);
  const clear=(kind:State['kind']='idle')=>{
    generation.current++;busy.current=false;
    setState({kind:kind==='report'?'idle':kind});setForeground(visible()&&network.current);
  };
  useLayoutEffect(()=>{
    alive.current=true;
    const visibility=()=>clear();
    const offline=()=>{network.current=false;clear();};
    const online=()=>{network.current=true;clear();};
    const pagehide=()=>{clear();setForeground(false);};
    const auth=()=>{revoked.current=true;clear('denied');};
    const connection=(e:Event)=>{
      const online=(e as CustomEvent<{online?:boolean}>).detail?.online;
      if(online===false){network.current=false;clear('error');}
      else if(online===true&&!network.current){network.current=true;clear();}
    };
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('offline',offline);window.addEventListener('online',online);
    window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',visibility);
    window.addEventListener('traksos-auth-external-change',auth);window.addEventListener('traksos-auth-expired',auth);
    window.addEventListener('traksos-connection',connection);
    return ()=>{
      alive.current=false;generation.current++;busy.current=false;
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('offline',offline);window.removeEventListener('online',online);
      window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',visibility);
      window.removeEventListener('traksos-auth-external-change',auth);window.removeEventListener('traksos-auth-expired',auth);
      window.removeEventListener('traksos-connection',connection);
    };
  },[]);
  const report=state.kind==='report'?state.report:null;
  useLayoutEffect(()=>{
    if(!report)return;
    let timer:ReturnType<typeof setTimeout>;
    const check=()=>{
      if(!regionalAdvertisingCurrent(report,Date.now())){clear('expired');return;}
      timer=setTimeout(check,Math.min(60000,Math.max(1,Date.parse(report.expiresAt)-Date.now())));
    };
    check();return ()=>clearTimeout(timer);
  },[report]);
  const authorized=()=>alive.current&&!revoked.current&&capability.sessionToken===getToken();
  const refresh=async()=>{
    if(busy.current||!authorized()||!visible())return;
    // Allow an explicit retry after an API connection failure.
    network.current=true;setForeground(true);busy.current=true;
    const requestGeneration=++generation.current,requestToken=capability.sessionToken;
    setState({kind:'loading'});
    const applicable=()=>regionalAdvertisingCanApply({requestGeneration,currentGeneration:generation.current,
      requestToken,currentToken:getToken(),authorized:authorized(),foreground:document.visibilityState==='visible',
      online:navigator.onLine&&network.current});
    try{
      const raw=await get<unknown>(path);
      if(!applicable())return;
      const decoded=decodeRegionalAdvertising(raw,capability,Date.now());
      setState('status' in decoded?{kind:'unavailable'}:{kind:'report',report:decoded});
    }catch(error){
      if(!applicable())return;
      if(error instanceof ApiError&&(error.status===401||error.status===403||error.code==='session_changed')){
        revoked.current=true;clear('denied');
      }else if(error instanceof ApiError&&error.status===404)setState({kind:'unavailable'});
      else if(error instanceof ApiError&&error.status===429)setState({kind:'limited'});
      else setState({kind:'error'});
    }finally{if(generation.current===requestGeneration)busy.current=false;}
  };
  if(capability.sessionToken!==getToken())return null;
  const show=foreground&&authorized()&&visible()&&network.current&&report&&regionalAdvertisingCurrent(report,Date.now())?report:null;
  const region=show?.scope.regionId==='spb'?'Санкт-Петербург':show?.scope.regionId==='lo'?'Ленинградская область':show?.scope.regionId;
  return <section className="card stack" aria-label="Реклама и доступность исполнителей">
    <h3>Реклама и доступность исполнителей</h3>
    <p className="note">Опубликованная рекомендация по отдельному согласованному периоду и региону, независимо от выбранной контрольной точки. Рекламные кампании и тарифы не изменяются.</p>
    <button className="btn ghost" type="button" onClick={()=>void refresh()}
      disabled={state.kind==='loading'||revoked.current||!visible()}>
      {state.kind==='loading'?'Загрузка…':'Получить рекомендацию'}
    </button>
    <div role="status" aria-live="polite">
      {state.kind==='denied'?<p className="note">Доступ не подтверждён. Откройте раздел заново.</p>:
        !foreground?<p className="note">Отчёт очищен. Запросите его снова при наличии связи.</p>:
        state.kind==='unavailable'?<p className="note">Подтверждённая рекомендация недоступна.</p>:
        state.kind==='limited'?<p className="note">Лимит запросов. Повторите позже.</p>:
        state.kind==='error'?<p className="note">Не удалось получить подтверждённую рекомендацию.</p>:
        state.kind==='expired'?<p className="note">Срок действия отчёта истёк.</p>:null}
    </div>
    {show&&<div className="stack">
      <b>{region} · {Object.hasOwn(SERVICES,show.scope.service)?SERVICES[show.scope.service].name:show.scope.service}</b>
      <p className="note">Период (UTC): {show.scope.from} — {show.scope.to}; конечная граница исключена.</p>
      <p>{REGIONAL_ADVERTISING_LABELS[show.recommendation]}</p>
      <p className="note">Действует до {show.expiresAt} (UTC). Решение принимается вручную; отсутствие сигнала не доказывает достаточное покрытие.</p>
    </div>}
  </section>;
}
