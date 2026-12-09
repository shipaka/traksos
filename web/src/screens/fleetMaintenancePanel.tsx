import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {api} from '../api.ts';
import {Field,useMe} from '../ui.tsx';
import {decodeMaintenanceDates,decodeReminderDays,maintenanceDateEdit,maintenanceKinds,parseReminderDays,maintenanceDateMin,maintenanceDateMax,
  type MaintenanceDate,type MaintenanceKind} from './fleetMaintenanceView.ts';

// Clear prior data before a fresh read. Only one operation may run at a time;
// an uncertain write is never silently replayed. The API also fences auth epochs.
function useOwnerResource<T>(path:string,decode:(value:unknown)=>T) {
  const [data,setData]=useState<T|null>(null);
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState('');
  const [sessionEnded,setSessionEnded]=useState(false);
  const active=useRef(false);
  const operation=useRef<AbortController|null>(null);
  const run=useCallback(async (body?:unknown)=>{
    if(!active.current||operation.current) return;
    const controller=new AbortController();
    operation.current=controller;
    setBusy(true);setMessage('');setData(null);
    const current=()=>active.current&&operation.current===controller&&!controller.signal.aborted;
    let writeConfirmed=false,writeFailed=false;
    try {
      if(body!==undefined){
        try {
          await api('PUT',path,body,{signal:controller.signal});
          writeConfirmed=true;
        }catch{
          writeFailed=true;
        }
      }
      if(!current())return;
      const next=decode(await api('GET',path,undefined,{signal:controller.signal}));
      if(!current())return;
      setData(next);
      if(writeFailed)setMessage('Сохранение не подтверждено. Показаны текущие данные сервера; проверьте их перед повторной попыткой.');
      else if(writeConfirmed)setMessage('Данные перечитаны после сохранения.');
    }catch{
      if(current())setMessage(body===undefined?'Не удалось получить данные.':'Не удалось проверить результат сохранения. Обновите данные перед повтором.');
    }finally{
      if(current()){operation.current=null;setBusy(false);}
    }
  },[path,decode]);
  useLayoutEffect(()=>{
    active.current=true;setSessionEnded(false);
    const onSession=()=>{
      active.current=false;operation.current?.abort();operation.current=null;
      setData(null);setBusy(false);setSessionEnded(true);setMessage('Сессия изменилась. Откройте раздел снова.');
    };
    window.addEventListener('traksos-auth-session-change',onSession);
    void run();
    return ()=>{
      active.current=false;operation.current?.abort();operation.current=null;
      window.removeEventListener('traksos-auth-session-change',onSession);
    };
  },[run]);
  return {data,busy,message,sessionEnded,reload:()=>run(),save:(body:unknown)=>run(body)};
}

const names:Record<MaintenanceKind,string>={maintenance:'Следующее ТО',inspection:'Следующий техосмотр'};

function DateEditor({kind,current,input,setInput,onSave}:{kind:MaintenanceKind;current?:MaintenanceDate;input:string;setInput:(v:string)=>void;onSave:(body:unknown)=>void}){
  const [error,setError]=useState('');
  const unchanged=input===(current?.dueOn??'');
  return <form className="stack" onSubmit={e=>{
    e.preventDefault();
    if(unchanged)return;
    try{const edit=maintenanceDateEdit(kind,input,current);setError('');onSave(edit);}
    catch(e){setError((e as Error).message);}
  }}>
    <Field label={names[kind]}><input className="field" type="date" min={maintenanceDateMin} max={maintenanceDateMax}
      value={input} onChange={e=>{setInput(e.target.value);setError('');}}/></Field>
    <span className="note">Текущий срок на сервере: {current?.dueOn??'не указан'}. Допустимые даты: 1900–9999 (до 24 декабря). Пустое поле — срок не указан.</span>
    {current?.dueOn&&(current.dueOn<maintenanceDateMin||current.dueOn>maintenanceDateMax)&&<span className="note">Старый срок вне диапазона календаря. Исправьте или очистите его.</span>}
    {!unchanged&&<button type="button" className="btn ghost small" onClick={()=>{setInput(current?.dueOn??'');setError('');}}>Отменить изменение срока</button>}
    {error&&<span role="alert">{error}</span>}
    <button className="btn ghost small" disabled={unchanged} type="submit">Сохранить срок</button>
  </form>;
}

export function FleetMaintenanceDatesPanel({vehicleId}:{vehicleId:string}){
  const {me}=useMe();
  if(!me?.id)return null;
  return <ScopedMaintenanceDates key={JSON.stringify([me.id,vehicleId])} vehicleId={vehicleId}/>;
}
function ScopedMaintenanceDates({vehicleId}:{vehicleId:string}){
  const state=useOwnerResource('/api/vehicles/'+encodeURIComponent(vehicleId)+'/maintenance-dates',decodeMaintenanceDates);
  // Only dirty input is retained across the protected re-read. No stale server
  // snapshot survives it, and nothing is automatically replayed.
  const [draft,setDraft]=useState<Partial<Record<MaintenanceKind,string>>>({});
  useEffect(()=>{
    if(state.sessionEnded){setDraft({});return;}
    if(!state.data)return;
    const rows=state.data;
    setDraft(old=>{
      const next={...old};
      for(const kind of maintenanceKinds)
        if(next[kind]===(rows.find(row=>row.kind===kind)?.dueOn??''))delete next[kind];
      return next;
    });
  },[state.data,state.sessionEnded]);
  return <div className="card stack">
    <b>Плановое обслуживание</b>
    <p className="note">Указывайте подтверждённые даты. Это не запись на обслуживание и не расчёт обязательного срока техосмотра.</p>
    {state.message&&<p role="status">{state.message}</p>}
    {state.busy?<span role="status">Обновление данных…</span>:state.data?maintenanceKinds.map(kind=>{
      const current=state.data!.find(row=>row.kind===kind);
      return <DateEditor key={kind+':'+(current?.id??'none')} kind={kind} current={current}
        input={draft[kind]??current?.dueOn??''}
        setInput={value=>setDraft(old=>{const next={...old};if(value===(current?.dueOn??''))delete next[kind];else next[kind]=value;return next;})}
        onSave={state.save}/>;
    }):!state.sessionEnded&&<button type="button" className="btn ghost small" onClick={state.reload}>Обновить данные</button>}
  </div>;
}

function ReminderEditor({days,onSave}:{days:number[];onSave:(body:unknown)=>void}){
  const [input,setInput]=useState(days.join(', '));
  const [error,setError]=useState('');
  const unchanged=(()=>{
    try{return JSON.stringify(parseReminderDays(input))===JSON.stringify(days);}
    catch{return false;}
  })();
  return <form className="stack" onSubmit={e=>{
    e.preventDefault();
    if(unchanged)return;
    try{const leadDays=parseReminderDays(input);setError('');onSave({leadDays});}
    catch(e){setError((e as Error).message);}
  }}>
    <Field label="За сколько дней напоминать" hint="Числа через запятую; 0 — в день срока. Пустое поле отключает будущие напоминания.">
      <input className="field" value={input} onChange={e=>{setInput(e.target.value);setError('');}}/>
    </Field>
    {error&&<span role="alert">{error}</span>}
    <button className="btn ghost small" type="submit" disabled={unchanged}>Сохранить настройки</button>
  </form>;
}

export function FleetMaintenanceReminderPanel(){
  const {me}=useMe();
  if(!me?.id)return null;
  return <ScopedMaintenanceReminders key={me.id}/>;
}
function ScopedMaintenanceReminders(){
  const state=useOwnerResource('/api/fleet/maintenance-reminders',decodeReminderDays);
  return <div className="card stack">
    <b>Настройка сроков напоминаний</b>
    <p className="note">Сохраняются выбранные интервалы для ТО и техосмотра. Доставка уведомлений требует работающего фонового сервиса; сохранение настройки её не подтверждает.</p>
    {state.message&&<p role="status">{state.message}</p>}
    {state.busy?<span role="status">Обновление данных…</span>:state.data?<ReminderEditor key={state.data.join(',')} days={state.data} onSave={state.save}/>
      :!state.sessionEnded&&<button type="button" className="btn ghost small" onClick={state.reload}>Обновить данные</button>}
  </div>;
}
