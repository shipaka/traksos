import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {decodeSla,slaLabels,type SlaView} from './ownerAssignmentView.ts';
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
export function OwnerDisputeSlaPanel({token}:{token:string}){
  const [data,setData]=useState<SlaView|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const mounted=useRef(false),epoch=useRef(0),flight=useRef(false);
  const current=(n:number)=>mounted.current&&n===epoch.current&&getToken()===token&&document.visibilityState==='visible';
  useLayoutEffect(()=>{
    mounted.current=true;
    function clear(){++epoch.current;flight.current=false;setData(null);setBusy(false);setError('');}
    document.addEventListener('visibilitychange',clear);
    for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,clear);
    return ()=>{mounted.current=false;++epoch.current;document.removeEventListener('visibilitychange',clear);
      for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,clear);};
  },[token]);
  async function load(){
    const n=epoch.current;if(flight.current||!current(n))return;
    flight.current=true;setBusy(true);setData(null);setError('');
    try{const d=decodeSla(await get<unknown>('/api/admin/owner-attention/disputes/sla'));if(current(n))setData(d);}
    catch{if(current(n))setError('Не удалось загрузить сроки.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(getToken()!==token)return null;
  return <div className="stack"><b>Контроль сроков споров</b>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>Обновить сроки</button>
    {error&&<p role="alert">{error}</p>}
    {data&&<>{data.coverage==='unavailable'?<p className="note">Нормативы не настроены.</p>:<>
      <span className="note">Срез: {date(data.asOf!)}. {data.coverage==='partial'?'Частичное покрытие.':'Только зарегистрированные споры.'}</span>
      <span className="note">Просрочено в выборке: {data.items.filter(i=>i.overdue).length}</span>
      {data.items.filter(i=>i.signals.length).map(i=><a className="list-item" key={i.caseId} href={'#/admin/case/'+i.caseId}><div className="stack"><b>{i.signals.map(s=>slaLabels[s]).join(' · ')}</b><span className="note">Срок: {date(i.dueAt)}</span><span className="note" style={{overflowWrap:'anywhere'}}>Спор: {i.caseId}</span></div></a>)}
      {!data.items.some(i=>i.signals.length)&&<p className="note">В выборке нет сигналов.</p>}
      <span className="note">Сигнал не означает отправленное уведомление.</span>
    </>}</>}
  </div>;
}
