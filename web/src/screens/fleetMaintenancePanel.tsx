import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {api,ApiError} from '../api.ts';
import {dateLabel,mskToday,maintenanceDueLabel,maintenanceReceiptMatches,reminderReceiptMatches,reminderPreview,revisionChanged} from './fleetMaintenancePresentation20261209.ts';
import {Field,useMe} from '../ui.tsx';
import {decodeMaintenanceDates,decodeReminderDays,maintenanceDateEdit,maintenanceKinds,maintenanceDateMin,maintenanceDateMax,
  type MaintenanceDate,type MaintenanceKind} from './fleetMaintenanceView.ts';

// Clear prior data before a fresh read. Only one operation may run at a time;
// an uncertain write is never silently replayed. The API also fences auth epochs.
function useOwnerResource<T>(path:string,decode:(value:unknown)=>T,matches:(body:unknown,receipt:unknown,current:T)=>boolean) {
  const [data,setData]=useState<T|null>(null);
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState('');
  const [readAt,setReadAt]=useState<number|null>(null);
  const [sessionEnded,setSessionEnded]=useState(false);
  const active=useRef(false);
  const operation=useRef<AbortController|null>(null);
  const run=useCallback(async (body?:unknown)=>{
    if(!active.current||operation.current) return;
    const controller=new AbortController();
    operation.current=controller;
    setBusy(true);setMessage('');setData(null);setReadAt(null);
    const current=()=>active.current&&operation.current===controller&&!controller.signal.aborted;
    let writeConfirmed=false,writeFailed=false,conflict=false;
    let receipt:unknown;
    try {
      if(body!==undefined){
        try {
          receipt=await api('PUT',path,body,{signal:controller.signal});
          writeConfirmed=true;
        }catch(error){
          writeFailed=true;conflict=error instanceof ApiError&&error.status===409;
        }
      }
      if(!current())return;
      const raw=await api('GET',path,undefined,{signal:controller.signal});
      if(!current())return;
      let next:T;
      try{next=decode(raw);}catch{setMessage((writeConfirmed?'Сервер ответил на сохранение, но результат не проверен. ':writeFailed?'Сохранение не подтверждено. ':'')+'Сервер вернул некорректные данные. Повторите чтение.');return;}
      setData(next);setReadAt(Date.now());
      if(conflict)setMessage('Версия изменилась. Сравните текущие данные с черновиком перед новым сохранением.');
      else if(writeFailed)setMessage('Сохранение не подтверждено. Показаны текущие данные сервера; проверьте их перед повторной попыткой.');
      else if(writeConfirmed)setMessage(matches(body,receipt,next)?'Настройка сохранена и проверена.':'Ответ о сохранении не совпадает с текущими данными сервера. Проверьте черновик и актуальное значение.');
    }catch{
      if(current())setMessage(body===undefined?'Не удалось получить данные.':(writeConfirmed?'Сервер ответил на сохранение, но контрольное чтение не состоялось. ':'Сохранение не подтверждено. ')+'Обновите данные перед повтором.');
    }finally{
      if(current()){operation.current=null;setBusy(false);}
    }
  },[path,decode,matches]);
  useLayoutEffect(()=>{
    active.current=true;setSessionEnded(false);
    const onSession=()=>{
      active.current=false;operation.current?.abort();operation.current=null;
      setData(null);setReadAt(null);setBusy(false);setSessionEnded(true);setMessage('Сессия изменилась. Откройте раздел снова.');
    };
    window.addEventListener('traksos-auth-session-change',onSession);
    void run();
    return ()=>{
      active.current=false;operation.current?.abort();operation.current=null;
      window.removeEventListener('traksos-auth-session-change',onSession);
    };
  },[run]);
  return {data,busy,message,readAt,sessionEnded,reload:()=>run(),save:(body:unknown)=>run(body)};
}

const names:Record<MaintenanceKind,string>={maintenance:'Следующее ТО',inspection:'Следующий техосмотр'};

type DateDraft={value:string;baseId:string|null;baseDate:string|null};
const shortNames:Record<MaintenanceKind,string>={maintenance:'ТО',inspection:'техосмотра'};
function DateEditor({kind,current,draft,setDraft,onSave,today}:{kind:MaintenanceKind;today:string;current?:MaintenanceDate;draft?:DateDraft;setDraft:(v:DateDraft|undefined)=>void;onSave:(body:unknown)=>void}){
  const [error,setError]=useState('');
  const input=draft?.value??current?.dueOn??'';
  const unchanged=input===(current?.dueOn??'');
  const needsRebase=!!draft&&revisionChanged(draft.baseId,current?.id??null);
  const invalid=!!input&&(input<maintenanceDateMin||input>maintenanceDateMax);
  const hintId='maintenance-range-'+kind;
  const label=shortNames[kind];
  return <form className="stack" onSubmit={e=>{
    e.preventDefault();
    if(unchanged||needsRebase||invalid)return;
    try{const edit=maintenanceDateEdit(kind,input,current);if(!input&&current?.dueOn&&!window.confirm('Очистить срок '+label+' '+dateLabel(current.dueOn)+'?'))return;setError('');onSave(edit);}
    catch(e){setError((e as Error).message);}
  }}>
    <Field label={names[kind]}><input className="field" type="date" min={maintenanceDateMin} max={maintenanceDateMax}
      aria-invalid={invalid||!!error} aria-describedby={hintId} value={input} onChange={e=>{
        const value=e.target.value;setError('');
        setDraft(value===(current?.dueOn??'')?undefined:{value,baseId:draft?draft.baseId:current?.id??null,baseDate:draft?draft.baseDate:current?.dueOn??null});
      }}/></Field>
    <span className="note" id={hintId}>Текущий срок на сервере: {dateLabel(current?.dueOn)}. {maintenanceDueLabel(current?.dueOn,today)} {current?.dueOn&&current.source==='owner_confirmed'?'Источник: подтверждено владельцем. ':''}Допустимые даты: 01.01.1900–24.12.9999. Пустое поле — срок не указан.</span>
    {invalid&&<span className="err" role="alert">Укажите дату в допустимом диапазоне.</span>}
    {needsRebase&&<div className="banner warn" role="status">Основание черновика: {dateLabel(draft.baseDate)}. Сейчас на сервере: {dateLabel(current?.dueOn)}. Ваш черновик: {dateLabel(input||null)}.
      <button type="button" className="btn ghost small" onClick={()=>setDraft({...draft,baseId:current?.id??null,baseDate:current?.dueOn??null})}>Применить черновик к новой версии</button>
    </div>}
    {!unchanged&&<button type="button" className="btn ghost small" onClick={()=>{setDraft(undefined);setError('');}}>Отменить изменение срока</button>}
    {error&&<span role="alert">{error}</span>}
    <button className="btn ghost small" disabled={unchanged||needsRebase||invalid} type="submit">{!input&&current?.dueOn?'Очистить срок ':'Сохранить срок '}{label}</button>
  </form>;
}

export function FleetMaintenanceDatesPanel({vehicleId}:{vehicleId:string}){
  const {me}=useMe();
  if(!me?.id)return null;
  return <ScopedMaintenanceDates key={JSON.stringify([me.id,vehicleId])} vehicleId={vehicleId}/>;
}
function ScopedMaintenanceDates({vehicleId}:{vehicleId:string}){
  const state=useOwnerResource('/api/vehicles/'+encodeURIComponent(vehicleId)+'/maintenance-dates',decodeMaintenanceDates,maintenanceReceiptMatches);
  // Only dirty input is retained across the protected re-read. No stale server
  // snapshot survives it, and nothing is automatically replayed.
  const [draft,setDraft]=useState<Partial<Record<MaintenanceKind,DateDraft>>>({});
  const [,setLastVisibleDay]=useState(()=>mskToday());
  const today=mskToday();
  useEffect(()=>{
    // Refresh local presentation when returning to the panel, without polling or another API read.
    const refresh=()=>{if(!document.hidden)setLastVisibleDay(mskToday());};
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  const heading=useRef<HTMLElement>(null),restoreFocus=useRef(false);
  useEffect(()=>{if(!state.busy&&restoreFocus.current){restoreFocus.current=false;heading.current?.focus();}},[state.busy]);
  const read=()=>{restoreFocus.current=true;state.reload();};
  const save=(body:unknown)=>{restoreFocus.current=true;state.save(body);};
  useEffect(()=>{
    if(state.sessionEnded){setDraft({});return;}
    if(!state.data)return;
    const rows=state.data;
    setDraft(old=>{
      const next={...old};
      for(const kind of maintenanceKinds)
        if(next[kind]?.value===(rows.find(row=>row.kind===kind)?.dueOn??''))delete next[kind];
      return next;
    });
  },[state.data,state.sessionEnded]);
  return <div className="card stack">
    <b ref={heading} tabIndex={-1}>Плановое обслуживание</b>
    <p className="note">Указывайте подтверждённые даты. Это не запись на обслуживание и не расчёт обязательного срока техосмотра.</p>
    {state.message&&<p role="status">{state.message}</p>}
    {state.readAt!==null&&<span className="note">Прочитано: {new Date(state.readAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК</span>}
    {state.data&&!state.busy&&<button type="button" className="btn ghost small" onClick={read}>Обновить сроки машины</button>}
    {state.busy?<span role="status">Обновление данных…</span>:state.data?maintenanceKinds.map(kind=>{
      const current=state.data!.find(row=>row.kind===kind);
      return <DateEditor key={kind+':'+(current?.id??'none')} kind={kind} current={current} today={today}
        draft={draft[kind]}
        setDraft={value=>setDraft(old=>{const next={...old};if(value===undefined)delete next[kind];else next[kind]=value;return next;})}
        onSave={save}/>;
    }):!state.sessionEnded&&<button type="button" className="btn ghost small" onClick={read}>Обновить данные</button>}
  </div>;
}

function ReminderEditor({days,input,setInput,onSave,needsRebase,onRebase}:{days:number[];input:string;setInput:(v:string)=>void;onSave:(body:unknown)=>void;needsRebase:boolean;onRebase:()=>void}){
  const preview=reminderPreview(input);
  const unchanged=!!preview.days&&JSON.stringify(preview.days)===JSON.stringify(days);
  const format=(values:number[])=>values.length?values.map(n=>n===0?'в день срока':'за '+n+' дн.').join(', '):'Напоминания выключены';
  return <form className="stack" onSubmit={e=>{
    e.preventDefault();
    if(unchanged||!preview.days||needsRebase)return;
    onSave({leadDays:preview.days,expectedLeadDays:days});
  }}>
    <p className="note">На сервере: {format(days)}.</p>
    <Field label="За сколько дней напоминать" hint="Числа через запятую; 0 — в день срока. Пустое поле отключает будущие напоминания.">
      <input className="field" value={input} aria-invalid={!!preview.error} aria-describedby="fleet-reminder-hint" onChange={e=>setInput(e.target.value)}/>
    </Field>
    <span id="fleet-reminder-hint" className={preview.error?'err':'note'}>{preview.error||'До 12 целых чисел, каждое от 0 до 366.'}</span>
    <div className="row" style={{flexWrap:'wrap'}}>{[14,7,0].map(n=><button type="button" key={n} className="btn ghost small" disabled={!preview.days||preview.days.includes(n)||preview.days.length>=12} onClick={()=>setInput([...preview.days!,n].sort((a,b)=>b-a).join(', '))}>{n===0?'В день срока':'За '+n+' дней'}</button>)}</div>
    {preview.days&&<p className="note" role="status">Будет сохранено: {format(preview.days)}. Повторы объединяются, интервалы сортируются.</p>}
    {needsRebase&&<div className="banner warn" role="status">Интервалы на сервере изменились после начала редактирования. Сравните текущие настройки с черновиком.
      <button type="button" className="btn ghost small" onClick={onRebase}>Применить черновик к новым интервалам</button>
    </div>}
    {!unchanged&&<button type="button" className="btn ghost small" onClick={()=>setInput(days.join(', '))}>Отменить изменение</button>}
    <button className="btn ghost small" type="submit" disabled={unchanged||!preview.days||needsRebase}>Сохранить настройки</button>
  </form>;
}

export function FleetMaintenanceReminderPanel(){
  const {me}=useMe();
  if(!me?.id)return null;
  return <ScopedMaintenanceReminders key={me.id}/>;
}
function ScopedMaintenanceReminders(){
  const state=useOwnerResource('/api/fleet/maintenance-reminders',decodeReminderDays,reminderReceiptMatches);
  const [draft,setDraft]=useState<{input:string;baseDays:number[]}|null>(null);
  const same=(a:number[]|null,b:number[])=>a!==null&&JSON.stringify(a)===JSON.stringify(b);
  useEffect(()=>{
    if(state.sessionEnded){setDraft(null);return;}
    if(state.data){const days=state.data;setDraft(old=>old&&same(reminderPreview(old.input).days,days)?null:old);}
  },[state.data,state.sessionEnded]);
  return <div className="card stack">
    <b>Настройка сроков напоминаний</b>
    <p className="note">Сохраняются выбранные интервалы для ТО и техосмотра. Доставка уведомлений требует работающего фонового сервиса; сохранение настройки её не подтверждает.</p>
    {state.message&&<p role="status">{state.message}</p>}
    {state.busy?<span role="status">Обновление данных…</span>:state.data?<>
      <button type="button" className="btn ghost small" onClick={state.reload}>Обновить интервалы напоминаний</button>
      <ReminderEditor days={state.data} input={draft?.input??state.data.join(', ')}
        setInput={input=>{const days=state.data!;setDraft(old=>input===days.join(', ')?null:{input,baseDays:old?.baseDays??days});}}
        needsRebase={!!draft&&!same(draft.baseDays,state.data)&&!same(reminderPreview(draft.input).days,state.data)}
        onRebase={()=>{const days=state.data!;setDraft(old=>old?{...old,baseDays:days}:null);}} onSave={state.save}/>
    </>:!state.sessionEnded&&<button type="button" className="btn ghost small" onClick={state.reload}>Обновить данные</button>}
  </div>;
}
