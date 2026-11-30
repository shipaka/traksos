import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {attentionEnabled,attentionLabels,attentionLinks,decodeOwnerAttention,priorityLabels,type AttentionView} from './adminOwnerAttentionView.ts';

const path='/api/admin/owner-attention';
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
export function AdminOwnerAttention(){
  const {me,mode}=useMe(),token=getToken();
  if(!token||!me?.roles.includes('admin')||mode!=='admin')return null;
  return <AttentionCard key={me.id+':'+token} token={token}/>;
}
function AttentionCard({token}:{token:string}){
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [data,setData]=useState<AttentionView|null>(null),[filter,setFilter]=useState('all'),[limit,setLimit]=useState(20);
  const epoch=useRef(0),mounted=useRef(false),flight=useRef(false);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';
  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){
      ++epoch.current;flight.current=false;setEnabled(false);setData(null);setBusy(false);setError('');setFilter('all');setLimit(20);
    }
    function check(){
      invalidate();
      if(getToken()!==token||document.visibilityState!=='visible')return;
      const n=epoch.current;
      void get<unknown>(path+'/capability').then(v=>{if(current(n))setEnabled(attentionEnabled(v));}).catch(()=>{});
    }
    check();
    document.addEventListener('visibilitychange',check);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{
      mounted.current=false;++epoch.current;flight.current=false;
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[token]);
  async function load(){
    const n=epoch.current;
    if(!enabled||flight.current||!current(n))return;
    flight.current=true;setBusy(true);setError('');setData(null);setLimit(20);
    try{
      const result=decodeOwnerAttention(await get<unknown>(path));
      if(current(n))setData(result);
    }catch{if(current(n))setError('Сводка недоступна. Повторите загрузку.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!enabled||getToken()!==token)return null;
  const items=data?.items.filter(i=>filter==='all'||i.source===filter)??[];
  return <section className="card stack" aria-label="Требует внимания">
    <b>Требует внимания</b>
    <p className="note">Сигналы из существующих реестров. Не являются общим числом уникальных дел или подтверждением банковских операций.</p>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{data?'Обновить сводку':'Загрузить рабочую очередь'}</button>
    {busy&&<p role="status">Загрузка…</p>}
    {error&&<p role="alert" className="banner warn">{error}</p>}
    {data&&<>
      <span className="note">Срез: {date(data.asOf)}. {data.complete?'Все подключённые категории имеют полное покрытие.':'Покрытие неполное. Отсутствие сигнала не доказывает отсутствие проблемы.'}</span>
      {data.sources.map(s=><div className="stack" key={s.source}>
        <div className="between"><b>{attentionLabels[s.source]}</b><span>{s.observed===null?'Нет данных':s.observed.open+s.observed.deferred}</span></div>
        <span className="note">{s.coverage==='unavailable'?'Источник недоступен':s.coverage==='partial'?'Частичные данные':'Подключённый реестр'}{s.observed&&s.observed.overdue>0?' · Просрочено: '+s.observed.overdue:''}</span>
        {s.observed!==null&&attentionLinks[s.source]&&<a className="btn ghost small" href={attentionLinks[s.source]}>К рабочему разделу</a>}
      </div>)}
      <label className="stack">Направление
        <select className="field" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(20);}}>
          <option value="all">Все направления</option>
          {data.sources.filter(s=>s.observed!==null).map(s=><option key={s.source} value={s.source}>{attentionLabels[s.source]}</option>)}
        </select>
      </label>
      {!items.length&&<p className="note">В выбранных данных нет наблюдаемых сигналов.</p>}
      {items.slice(0,limit).map(i=><div className="stack" key={i.source+':'+i.id}>
        <div className="between"><b>{attentionLabels[i.source]}</b><span className={'pill '+(i.priority==='critical'?'bad':'')}>{priorityLabels[i.priority]}</span></div>
        <span className="note" style={{overflowWrap:'anywhere'}}>ID: {i.id}</span>
        <span className="note">Время записи: {date(i.appearedAt)} · {i.state==='open'?'Открыто':'Отложено'}</span>
        {i.dueAt!==null&&<span className="note">Срок исходного процесса: {date(i.dueAt)}</span>}
      </div>)}
      {items.length>limit&&<button type="button" className="btn ghost small" onClick={()=>setLimit(n=>n+20)}>Показать ещё ({items.length-limit})</button>}
    </>}
  </section>;
}
