import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {decodeRoutingState,decodeRoutingLoad,decodeRoutingResult,routingCommand,type RoutingState,type LoadView} from './ownerDisputeRoutingView.ts';
const base='/api/admin/owner-attention/disputes';
const statusLabels={candidate:'Есть свободная ёмкость',at_capacity:'Лимит достигнут',off_shift:'Вне смены',ineligible:'Нет действующего допуска',unknown:'Данные неизвестны'};
const modeLabels={none:'Нет назначения',manual:'Ручное назначение',automatic:'Автоматическое',automatic_handoff:'Передача между сменами',automatic_fallback:'Возврат руководителю'};
const time=(n:number)=>new Date(n).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
export function OwnerDisputeRoutingCard({token,caseId}:{token:string;caseId:string}){
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [state,setState]=useState<RoutingState|null>(null),[load,setLoad]=useState<LoadView|null>(null),[confirmed,setConfirmed]=useState(false);
  const mounted=useRef(false),epoch=useRef(0),flight=useRef(false);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';
  const path=base+'/'+caseId+'/routing';
  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){
      ++epoch.current;flight.current=false;setEnabled(false);setBusy(false);setState(null);setLoad(null);setConfirmed(false);setMessage('');
    }
    function check(){
      invalidate();const n=epoch.current;if(!current(n))return;
      void get<{enabled:boolean}>(base+'/routing/capability').then(r=>{if(current(n)&&r?.enabled===true)setEnabled(true);}).catch(()=>{});
    }
    check();document.addEventListener('visibilitychange',check);
    for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,invalidate);
    return ()=>{mounted.current=false;++epoch.current;flight.current=false;document.removeEventListener('visibilitychange',check);
      for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,invalidate);};
  },[token,caseId]);
  async function refresh(){
    const n=epoch.current;if(!enabled||flight.current||!current(n))return;
    flight.current=true;setBusy(true);setState(null);setLoad(null);setConfirmed(false);setMessage('');
    try{
      const s=decodeRoutingState(await get<unknown>(path),caseId);if(!current(n))return;
      const l=decodeRoutingLoad(await get<unknown>(base+'/routing/load'));if(current(n)){setState(s);setLoad(l);}
    }catch{if(current(n))setMessage('Состояние назначения или загрузка смены недоступны.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  async function submit(){
    const n=epoch.current;
    if(!enabled||flight.current||!current(n)||!state||!load||load.coverage!=='configured_roster_only'||!confirmed)return;
    const command=routingCommand(state);if(!command)return;
    if(!window.confirm(command.action==='first'?'Запустить подбор ответственного по действующей смене?':'Проверить передачу задачи после окончания смены?'))return;
    flight.current=true;setBusy(true);setState(null);setLoad(null);setConfirmed(false);setMessage('');
    try{
      const result=decodeRoutingResult(await post<unknown>(path,command));if(current(n))setMessage(result+' Обновите данные.');
    }catch{if(current(n))setMessage('Результат не подтверждён. Обновите состояние и историю назначения; запрос автоматически не повторяется.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!enabled||getToken()!==token)return null;
  return <section className="card stack">
    <b>Смена и распределение спора</b>
    <div className="note">Загрузка учитывает только открытые споры. Смена — заданный график, не подтверждение присутствия. Ручное назначение не заменяется автоматически.</div>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void refresh()}>{state?'Обновить смену':'Проверить смену и загрузку'}</button>
    {busy&&<div role="status" className="note">Загрузка…</div>}
    {message&&<div role="status" className="note">{message}</div>}
    {state&&load&&<>
      <div className="sum"><span>Текущее назначение</span><b>{modeLabels[state.assignmentMode]}</b></div>
      <div className="note">График {load.rosterVersion} · срез {time(load.asOf)}. Отдельный снимок; перед записью сервер проверит всё повторно.</div>
      {load.coverage==='partial'&&<div className="banner warn">Неполные данные о сменах — запуск недоступен.</div>}
      {!load.items.length&&<div className="note">График не содержит сотрудников.</div>}
      {load.items.map(r=><div key={r.staffId} className="stack" style={{gap:3}}>
        <div className="sum"><b>Сотрудник {r.staffId.slice(0,8)}</b><span>{statusLabels[r.status]}</span></div>
        <div className="note">Открытые споры: {r.openDisputes??'—'} / лимит {r.capacity??'—'}{r.shiftEndAt===null?'':' · смена до '+time(r.shiftEndAt)}</div>
        {load.coverage==='configured_roster_only'&&load.recommendedStaffId===r.staffId&&<div className="note">Предварительный кандидат, не резервирование.</div>}
      </div>)}
      {!routingCommand(state)?<div className="note">Для текущего назначения автоматическая операция недоступна.</div>:<>
        <label><input type="checkbox" checked={confirmed} disabled={busy||load.coverage!=='configured_roster_only'} onChange={e=>setConfirmed(e.target.checked)}/> Подтверждаю проверку и возможное изменение ответственного.</label>
        <button className="btn" type="button" disabled={busy||!confirmed||load.coverage!=='configured_roster_only'} onClick={()=>void submit()}>{state.action==='first'?'Подобрать и назначить':'Проверить передачу смене'}</button>
        <div className="note">Если подходящего сотрудника нет, задача остаётся или возвращается руководителю. Срок спора не переносится.</div>
      </>}
    </>}
  </section>;
}
