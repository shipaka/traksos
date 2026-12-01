import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {decodeStaffOverview,formatObservation,sourceLabels,type StaffOverview} from './ownerUnifiedStaffOverviewView.ts';
const msk=(v:string|number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
export function OwnerUnifiedStaffOverview({token,role}:{token:string;role:'admin'|'moderator'}){
  const [available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [report,setReport]=useState<StaffOverview|null>(null);
  const epoch=useRef(0),mounted=useRef(false),flight=useRef(false);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';
  const base='/api/mod/owner-attention/overview';
  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){
      ++epoch.current;flight.current=false;setAvailable(false);setBusy(false);setReport(null);setError('');
    }
    function check(){
      invalidate();const n=epoch.current;
      if(!current(n))return;
      void get<{enabled:boolean}>(base+'/capability').then(r=>{if(current(n)&&r?.enabled===true)setAvailable(true);}).catch(()=>{});
    }
    check();
    document.addEventListener('visibilitychange',check);
    for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,invalidate);
    return ()=>{mounted.current=false;++epoch.current;flight.current=false;document.removeEventListener('visibilitychange',check);
      for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,invalidate);};
  },[token,role]);
  async function load(){
    const n=epoch.current;
    if(!available||flight.current||!current(n))return;
    flight.current=true;setBusy(true);setError('');setReport(null);
    try{
      const data=decodeStaffOverview(await get<unknown>(role==='admin'?'/api/admin/owner-attention/overview':base),role);
      if(current(n))setReport(data);
    }catch{if(current(n))setError('Сводка недоступна. Обновите данные.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!available||getToken()!==token)return null;
  return <section className="card stack">
    <b>Рабочие очереди по направлениям</b>
    <div className="note">Отдельные снимки действующих реестров, до 30 записей на очередь. Назначение не расширяет права.</div>
    <button type="button" className="btn ghost" disabled={busy} onClick={()=>void load()}>{report?'Обновить сводку':'Загрузить сводку'}</button>
    {busy&&<div className="note" role="status">Загрузка…</div>}
    {error&&<div className="banner warn" role="alert">{error}</div>}
    {report&&<>
      <div className="note">Наблюдение: {msk(report.startedAt)} — {msk(report.finishedAt)}. Не единый момент времени; итоги не складываются.</div>
      {!report.rows.length&&<div className="note">Нет подключённых источников для этого режима.</div>}
      {report.rows.map(r=><div key={r.source} className="stack" style={{gap:4}}>
        <b>{sourceLabels[r.source]}</b>
        <div className="sum"><span>Мои задачи</span><span>{formatObservation(r.mine)}</span></div>
        {r.fallback&&<div className="sum"><span>Без действующего ответственного</span><span>{formatObservation(r.fallback)}</span></div>}
      </div>)}
      {report.escalation&&<div className="stack">
        <b>Контроль сроков споров</b>
        {report.escalation.coverage==='unavailable'?<div className="note">Нет подключённой политики сроков или источник недоступен.</div>:<>
          <div className="note">{report.escalation.coverage==='partial'?'Неполное наблюдение. ':''}Срез {msk(report.escalation.asOf!)}. Сигналы могут пересекаться; уведомления не отправлялись.</div>
          <div className="sum"><span>Просрочено</span><b>{report.escalation.observedOverdue}</b></div>
          <div className="sum"><span>Требуют эскалации</span><b>{report.escalation.observedEscalation}</b></div>
          <div className="sum"><span>Давно без ответственного</span><b>{report.escalation.observedUnassigned}</b></div>
        </>}
      </div>}
      <button type="button" className="btn ghost" onClick={()=>setReport(null)}>Скрыть сводку</button>
    </>}
  </section>;
}
