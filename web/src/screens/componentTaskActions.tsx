import {useEffect,useRef,useState} from 'react';
import {get,post,getToken} from '../api.ts';
import {taskActionPath,decodeTaskOptions,taskCommand,taskResultValid,type TaskScope,type TaskRow,type TaskOptions,type Kind} from './componentTaskActionsView.ts';
type Props={scope:TaskScope;row:TaskRow;audience:'owner'|'mechanic';isCurrent:()=>boolean;refresh:()=>void};
const labels:Record<Kind,string>={assigned:'Назначить / передать',accepted:'Принять задачу',unassigned:'Снять назначение',rescheduled:'Изменить срок',completed:'Подтвердить обслуживание',cancelled:'Отменить задачу'};
export function ComponentTaskActions(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),alive=useRef(false),epoch=useRef(0),lock=useRef(false);
  const [options,setOptions]=useState<TaskOptions|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [kind,setKind]=useState<Kind|' ' >(' '),[choice,setChoice]=useState(''),[note,setNote]=useState(''),[plan,setPlan]=useState('');
  const pending=useRef<ReturnType<typeof taskCommand>>(null);
  const path=taskActionPath(p.scope);
  const current=()=>alive.current&&!!token.current&&token.current===getToken()&&document.visibilityState==='visible'&&
    latest.current.isCurrent()&&latest.current.row.key===p.row.key&&latest.current.row.version===p.row.version;
  const clear=()=>{epoch.current++;lock.current=false;pending.current=null;setOptions(null);setBusy(false);setError(false);setKind(' ');setChoice('');setNote('');setPlan('');};
  useEffect(()=>{
    alive.current=true;
    window.addEventListener('traksos-auth-external-change',clear);window.addEventListener('traksos-auth-expired',clear);
    document.addEventListener('visibilitychange',clear);
    return()=>{alive.current=false;epoch.current++;window.removeEventListener('traksos-auth-external-change',clear);
      window.removeEventListener('traksos-auth-expired',clear);document.removeEventListener('visibilitychange',clear);};
  },[]);
  const load=async()=>{
    if(!path||lock.current||!current())return;clear();lock.current=true;const n=epoch.current;setBusy(true);
    try{const raw=await get<unknown>(path+'/options');if(!current()||n!==epoch.current)return;
      const decoded=decodeTaskOptions(raw,p.row,p.audience);if(!decoded)throw Error('task_changed');setOptions(decoded);
    }catch{if(current()&&n===epoch.current)setError(true);}
    finally{if(n===epoch.current){lock.current=false;if(current())setBusy(false);}}
  };
  const submit=async()=>{
    if(!options||!path||kind===' '||lock.current||!current())return;
    let cmd=pending.current;
    try{cmd=cmd??taskCommand(options,kind,choice,note,plan,crypto.randomUUID(),Date.now());}
    catch{setError(true);return;}
    if(!cmd){setError(true);return;}
    pending.current=cmd;lock.current=true;setBusy(true);setError(false);const n=epoch.current;
    try{const raw=await post<unknown>(path+'/events',cmd);if(!current()||n!==epoch.current)return;
      if(!taskResultValid(raw,p.row,kind))throw Error('invalid_task_result');
      clear();latest.current.refresh();
    }catch{if(current()&&n===epoch.current)setError(true);}
    finally{if(n===epoch.current){lock.current=false;if(current())setBusy(false);}}
  };
  if(!path||!token.current||token.current!==getToken()||!p.isCurrent())return null;
  const frozen=busy||pending.current!==null;
  return <div className="stack">
    <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void load()}>Действия по задаче</button>
    {error&&<span role="alert">Действие не подтверждено. Повторите тот же запрос или обновите сводку.</span>}
    {busy&&<span role="status">Проверяем задачу…</span>}
    {options&&<><label>Действие<select disabled={frozen} value={kind} onChange={e=>{setKind(e.target.value as Kind|' ');setChoice('');setNote('');setPlan('');}}>
      <option value=" ">Выберите действие</option>{options.allowed.map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>
      {kind==='assigned'&&<label>Ответственный<select disabled={frozen} value={choice} onChange={e=>setChoice(e.target.value)}>
        <option value="">Выберите механика</option>{options.assignees.map(a=><option key={a.membershipId} value={a.membershipId}>{a.label}</option>)}</select></label>}
      {kind==='completed'&&<label>Подтверждённая работа<select disabled={frozen} value={choice} onChange={e=>setChoice(e.target.value)}>
        <option value="">Выберите запись ремонта</option>{options.repairs.map(r=><option key={r.confirmationRef} value={r.confirmationRef}>{r.label}</option>)}</select></label>}
      {(kind==='unassigned'||kind==='cancelled')&&<label>Причина<textarea disabled={frozen} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/></label>}
      {kind==='rescheduled'&&<label>Новая дата (МСК, пусто — без даты)<input type="datetime-local" disabled={frozen} value={plan} onChange={e=>setPlan(e.target.value)}/></label>}
      {kind==='completed'&&<span className="note">Подтверждается существующая запись работ. Следующий интервал автоматически не рассчитывается.</span>}
      {kind!==' '&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>void submit()}>{pending.current?'Повторить тот же запрос':'Подтвердить действие'}</button>}
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>{clear();latest.current.refresh();}}>Обновить сводку</button>
    </>}
  </div>;
}
