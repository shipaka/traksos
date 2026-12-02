import {useLayoutEffect,useRef,useState} from 'react';
import {ApiError,get,getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {SERVICES} from '../dict.ts';
import {AdminRegionalDemandReport,type RegionalDemandReport} from './adminRegionalDemandReport.tsx';
import {regionalPeriod,validateRegionalReport,validateRegionalScopes,type RegionalScope} from './adminRegionalDemandContract.ts';

const base='/api/admin/regional-demand/scopes';
function requestError(error:unknown){
  if(error instanceof ApiError){
    if(error.status===403)return 'Раздел отключён или доступ не разрешён.';
    if(error.status===404)return 'Раздел или область недоступны. Обновите список областей.';
    if(error.status===400)return 'Сервер отклонил период отчёта. Проверьте границы и время UTC.';
    if(error.status===0)return 'Нет связи с сервером. Повторите запрос.';
    return 'Не удалось получить данные. Повторите запрос.';
  }
  return 'Некорректный или устаревший ответ сервера. Обновите список областей.';
}
function ScopedRegionalDemand({sessionToken}:{sessionToken:string}){
  const [scopes,setScopes]=useState<RegionalScope[]|null>(null);
  const [selected,setSelected]=useState('');
  const [from,setFrom]=useState('');
  const [until,setUntil]=useState('');
  const [report,setReport]=useState<RegionalDemandReport|null>(null);
  const [busy,setBusy]=useState<'scopes'|'report'|null>(null);
  const [error,setError]=useState('');
  const generation=useRef(0);
  // Synchronous cleanup on unmount/account change; old requests may still finish.
  useLayoutEffect(()=>()=>{generation.current++;},[]);
  const current=(ticket:number)=>ticket===generation.current&&getToken()===sessionToken;
  const clear=()=>{
    generation.current++;setReport(null);setBusy(null);setError('');
  };
  const scope=scopes?.find(s=>s.scopeId===selected);
  const loadScopes=async()=>{
    clear();setScopes(null);setSelected('');setFrom('');setUntil('');
    const ticket=++generation.current;
    if(!current(ticket))return;
    setBusy('scopes');
    try{
      const raw=await get<unknown>(base);
      if(!current(ticket))return;
      const list=validateRegionalScopes(raw);
      setScopes(list);
      // Explicit user selection; never silently switch to another region.
    }catch(e){if(current(ticket))setError(requestError(e));}
    finally{if(current(ticket))setBusy(null);}
  };
  const loadReport=async()=>{
    clear();
    if(!scope)return;
    const ticket=++generation.current;
    if(!current(ticket))return;
    let period;
    try{period=regionalPeriod(from,until,scope.cadenceSeconds);}
    catch(e){setError(e instanceof Error?e.message:'Проверьте период');return;}
    setBusy('report');
    try{
      const q=new URLSearchParams(period);
      const raw=await get<unknown>(base+'/'+encodeURIComponent(scope.scopeId)+'/report?'+q.toString());
      if(!current(ticket))return;
      setReport(validateRegionalReport(raw,scope,period));
    }catch(e){if(current(ticket))setError(requestError(e));}
    finally{if(current(ticket))setBusy(null);}
  };
  // Also guard rendering against a token change before a parent remount.
  if(getToken()!==sessionToken)return null;
  return <section className="stack">
    <p className="note">Отчёты по настроенным контрольным точкам. Наблюдения не означают подтверждённый дефицит во всём регионе.</p>
    <div className="row"><button type="button" className="btn" disabled={busy==='scopes'} onClick={()=>void loadScopes()}>
      {busy==='scopes'?'Загружаем области…':'Загрузить области'}
    </button></div>
    {scopes?.length===0&&<p className="note">Нет настроенных областей наблюдения.</p>}
    {!!scopes?.length&&<>
      <label className="stack">Область наблюдения
        <select className="field" value={selected} onChange={e=>{clear();setSelected(e.target.value);setFrom('');setUntil('');}}>
          <option value="">Выберите область</option>
          {scopes.map(s=><option key={s.scopeId} value={s.scopeId}>{s.region==='spb'?'Санкт-Петербург':'Ленинградская область'} · {s.zone} · {SERVICES[s.service]?.name??s.service} · {s.pointId}</option>)}
        </select>
      </label>
      {scope&&<>
        <p className="note">Время UTC, не местное. Интервал наблюдений: {scope.cadenceSeconds/60} мин. Максимум 30 суток; конечная граница исключена.</p>
        <div className="grid2">
          <label className="stack">Начало периода (UTC)<input className="field" type="datetime-local" step={scope.cadenceSeconds} value={from} onChange={e=>{clear();setFrom(e.target.value);}}/></label>
          <label className="stack">Конец периода (UTC)<input className="field" type="datetime-local" step={scope.cadenceSeconds} value={until} onChange={e=>{clear();setUntil(e.target.value);}}/></label>
        </div>
        <button type="button" className="btn" disabled={busy!==null||!from||!until} onClick={()=>void loadReport()}>
          {busy==='report'?'Загружаем отчёт…':'Показать отчёт'}
        </button>
      </>}
    </>}
    {error&&<div className="banner warn" role="alert">{error}</div>}
    {report&&<AdminRegionalDemandReport report={report}/>}
  </section>;
}
export function AdminRegionalDemand(){
  const {me}=useMe();
  const token=getToken();
  // External auth events can occur before the parent refreshes its profile.
  const [,rerender]=useState(0);
  useLayoutEffect(()=>{
    const changed=()=>rerender(n=>n+1);
    window.addEventListener('traksos-auth-external-change',changed);
    window.addEventListener('traksos-auth-expired',changed);
    return ()=>{
      window.removeEventListener('traksos-auth-external-change',changed);
      window.removeEventListener('traksos-auth-expired',changed);
    };
  },[]);
  if(!me?.id||!me.roles.includes('admin')||!token)return <p className="note">Раздел доступен администратору.</p>;
  // Internal React key, never rendered to DOM or persisted. Token-only changes
  // and identity changes remount the entire request/filter scope.
  return <ScopedRegionalDemand key={JSON.stringify([me.id,token])} sessionToken={token}/>;
}
