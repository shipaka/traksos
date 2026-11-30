import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,ApiError} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeApprovedLtv,ltvEnabled,ltvRub,ltvBucketLabel,type LtvView} from './adminObservedLtvView.ts';

const path='/api/admin/advertising/observed-ltv';
const utc=(v:string)=>v.replace('T',' ').replace('.000Z',' UTC');
const status={complete:'Полные данные',partial:'Частичные данные',unavailable:'Нет данных'} as const;

export function AdminObservedLtv(){
  const {me,mode}=useMe(),token=getToken();
  if(!token||!me?.roles.includes('admin')||me.owner_id||mode!=='admin')return null;
  return <ReportCard key={me.id+':'+token} token={token}/>;
}
function ReportCard({token}:{token:string}){
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [data,setData]=useState<LtvView|null>(null),[limit,setLimit]=useState(10);
  const epoch=useRef(0),mounted=useRef(false),flight=useRef(false);
  const expiry=useRef<ReturnType<typeof setTimeout>|null>(null);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';
  function clearExpiry(){if(expiry.current!==null){clearTimeout(expiry.current);expiry.current=null;}}
  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){
      ++epoch.current;flight.current=false;clearExpiry();
      setEnabled(false);setData(null);setBusy(false);setError('');setLimit(10);
    }
    function check(){
      invalidate();
      if(getToken()!==token||document.visibilityState!=='visible')return;
      const n=epoch.current;
      void get<unknown>(path+'/capability').then(v=>{if(current(n))setEnabled(ltvEnabled(v));}).catch(()=>{});
    }
    check();
    document.addEventListener('visibilitychange',check);
    for(const event of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])
      window.addEventListener(event,invalidate);
    return ()=>{
      mounted.current=false;++epoch.current;flight.current=false;clearExpiry();
      document.removeEventListener('visibilitychange',check);
      for(const event of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])
        window.removeEventListener(event,invalidate);
    };
  },[token]);
  async function load(){
    const n=epoch.current;
    if(!enabled||flight.current||!current(n))return;
    flight.current=true;clearExpiry();setBusy(true);setError('');setData(null);setLimit(10);
    try{
      const result=decodeApprovedLtv(await get<unknown>(path));
      if(!current(n))return;
      setData(result);
      const deadline=Date.parse(result.expiresAt);
      function expire(){
        if(!current(n))return;
        if(Date.now()>=deadline){
          setData(null);setError('Срок действия отчёта истёк.');expiry.current=null;
        }else expiry.current=setTimeout(expire,Math.min(60000,deadline-Date.now()));
      }
      expire();
    }catch(e){
      if(current(n)){
        setError('Утверждённый отчёт недоступен. Повторите загрузку.');
        if(e instanceof ApiError&&(e.status===401||e.status===403)){setEnabled(false);setError('');}
      }
    }finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!enabled||getToken()!==token)return null;
  const report=data&&Date.parse(data.expiresAt)>Date.now()?data.report:null;
  return <section className="card stack" aria-label="Доходность привлечённых клиентов">
    <b>Доходность привлечённых клиентов</b>
    <p className="note">Фактические комиссии за период наблюдения, а не прогноз дохода клиента, оборот или прибыль компании.</p>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{report?'Обновить отчёт':'Загрузить отчёт'}</button>
    {busy&&<p role="status">Загрузка…</p>}
    {error&&<p className="banner warn" role="alert">{error}</p>}
    {report&&data&&<>
      <span className="note">Привлечение: {report.scope.cohortFrom} — {report.scope.cohortToExclusive} (не включая конечную дату, UTC).</span>
      <span className="note">Наблюдение до {report.scope.observedToExclusive} (не включая дату, UTC). Утверждён: {utc(data.approvedAt)}. Действует до {utc(data.expiresAt)}.</span>
      <span className="note">Версия отчёта: {data.releaseId}</span>
      {report.coverage==='restricted'&&<p className="note">Часть данных не показана по правилам конфиденциальности. Итоги по всем каналам не рассчитываются.</p>}
      {!report.rows.length&&<p className="note">Нет показателей, разрешённых к отображению. Это не означает отсутствие клиентов или дохода.</p>}
      {report.rows.slice(0,limit).map(r=><div className="stack" key={r.bucket}>
        <b style={{overflowWrap:'anywhere'}}>{ltvBucketLabel(r.bucket)}</b>
        <div className="between"><span>Привлечено клиентов</span><b>{r.acquiredCustomers}</b></div>
        <div className="between"><span>Плативших клиентов</span><b>{r.payingCustomers??'Нет данных'}</b></div>
        <div className="between"><span>Комиссии за вычетом возвратов</span><b>{ltvRub(r.netCommissionKopecks)}</b></div>
        <div className="between"><span>Комиссия на привлечённого клиента (LTV)</span><b>{ltvRub(r.observedNetCommissionPerAcquiredCustomerKopecks)}</b></div>
        <div className="between"><span>Учтённые переменные расходы</span><b>{ltvRub(r.variableCostKopecks)}</b></div>
        <div className="between"><span>Комиссии за вычетом переменных расходов</span><b>{ltvRub(r.observedContributionKopecks)}</b></div>
        <div className="between"><span>Вклад на привлечённого клиента</span><b>{ltvRub(r.observedContributionPerAcquiredCustomerKopecks)}</b></div>
        <span className="note">Комиссии: {status[r.financeCoverage]} · расходы: {status[r.costCoverage]}</span>
      </div>)}
      {report.rows.length>limit&&<button type="button" className="btn ghost small" onClick={()=>setLimit(n=>n+10)}>Показать ещё</button>}
    </>}
  </section>;
}
