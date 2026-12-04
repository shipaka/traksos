import {useEffect,useRef,useState} from 'react';
import {get,post,getToken} from '../api.ts';
import {useStaffRead} from './staffCabinetRefresh.tsx';
type State='assigned'|'in_progress'|'reported_done'|'accepted'|'cancelled';
type Task={id:string;title:string;instructions:string;dueOn:string|null;state:State;version:number;lastNote:string};
type Action='start'|'report'|'accept'|'return'|'cancel';
const labels:Record<State,string>={assigned:'Назначено',in_progress:'В работе',reported_done:'Ожидает подтверждения',accepted:'Принято владельцем',cancelled:'Отменено'};
const actions:Record<Action,string>={start:'Начать',report:'Сообщить о выполнении',accept:'Принять результат',return:'Вернуть в работу',cancel:'Отменить'};
const allowed=(role:'owner'|'mechanic',s:State):Action[]=>role==='mechanic'?(s==='assigned'?['start']:s==='in_progress'?['report']:[]):s==='reported_done'?['accept','return','cancel']:s==='assigned'||s==='in_progress'?['cancel']:[];
type Pending={url:string;body:Record<string,unknown>;kind:'create'|'action'};
type Receipt={requestId:string;confirmed:boolean;taskId?:string;version?:number;state?:State};
type TaskEvent={version:number;state:State;note:string;actorRole:'owner'|'mechanic';createdAt:string};
export function FleetMechanicTaskPanel({path,role}:{path:string;role:'owner'|'mechanic'}){
  const [open,setOpen]=useState(false);
  return <section className="stack"><button type="button" className="btn ghost" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Скрыть задания':'Рабочие задания'}</button>
    {open&&<TaskList key={path+':'+role} path={path} role={role}/>}</section>;
}
function TaskList({path,role}:{path:string;role:'owner'|'mechanic'}){
  const token=getToken();
  const [after,setAfter]=useState<string|null>(null);
  const read=useStaffRead(()=>get<{items:Task[];nextCursor:string|null}>(path+(after?'?after='+encodeURIComponent(after):'')),path+':'+(after??''));
  const [title,setTitle]=useState(''),[instructions,setInstructions]=useState(''),[dueOn,setDueOn]=useState('');
  const [note,setNote]=useState(''),[chosen,setChosen]=useState<{task:Task;action:Action}|null>(null);
  const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const send=async(req:Pending)=>{
    if(lock.current||!alive.current||!navigator.onLine||!token||getToken()!==token)return;
    lock.current=true;setBusy(true);setError('');setPending(req);
    try{
      await post(req.url,req.body);
      if(alive.current&&getToken()===token){
        setPending(null);setChosen(null);setNote('');
        if(req.kind==='create'){setTitle('');setInstructions('');setDueOn('');setAfter(null);}
        await read.reload();
      }
    }catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Не получено подтверждение действия');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  const checkReceipt=async()=>{
    if(!pending||lock.current||!alive.current||!navigator.onLine||!token||getToken()!==token)return;
    const id=String(pending.body.requestId);
    lock.current=true;setBusy(true);setError('');
    try{
      const receipt=await get<Receipt>(path+'/receipts/'+encodeURIComponent(id));
      if(!alive.current||getToken()!==token)return;
      if(receipt.requestId!==id)throw Error('Неверное подтверждение');
      if(receipt.confirmed===true){
        setPending(null);setChosen(null);setNote('');
        if(pending.kind==='create'){setTitle('');setInstructions('');setDueOn('');setAfter(null);}
        await read.reload();
      }else setError('Запись пока не подтверждена сервером. Это не означает, что запрос не выполнен. Можно проверить снова или повторить тот же запрос.');
    }catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Подтверждение недоступно');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  const submit=(kind:'create'|'action',url:string,body:Record<string,unknown>)=>{
    if(pending||lock.current)return;
    if(typeof crypto?.randomUUID!=='function'){setError('Не удалось создать безопасный ключ запроса');return;}
    void send({url,kind,body:{...body,requestId:crypto.randomUUID()}});
  };
  return <section className="stack" aria-label="Рабочие задания">
    <h3>Рабочие задания</h3>
    <p className="note">Только действующее назначение. Принятие результата — внутренний рабочий статус, не документ о ремонте, безопасности или оплате.</p>
    {role==='owner'&&<form className="stack" onSubmit={e=>{e.preventDefault();submit('create',path,{title,instructions,dueOn:dueOn||null});}}>
      <label>Название задания<input className="field" required maxLength={160} value={title} disabled={!!pending||busy} onChange={e=>setTitle(e.currentTarget.value)}/></label>
      <label>Что необходимо сделать<textarea className="field" maxLength={2000} value={instructions} disabled={!!pending||busy} onChange={e=>setInstructions(e.currentTarget.value)}/></label>
      <label>Срок (необязательно)<input className="field" type="date" value={dueOn} disabled={!!pending||busy} onChange={e=>setDueOn(e.currentTarget.value)}/></label>
      <button className="btn" type="submit" disabled={!title.trim()||!!pending||busy||read.loading||!!read.error}>Назначить задание</button>
    </form>}
    {error&&<p role="alert">{error}</p>}
    {pending&&<div className="card stack"><p>Ответ на отправленное действие не подтверждён. Повтор использует тот же ключ. Не создавайте новое задание до сверки.</p>
      <button className="btn ghost" disabled={busy} onClick={()=>void checkReceipt()}>Проверить подтверждение на сервере</button>
      <button className="btn ghost" disabled={busy} onClick={()=>void send(pending)}>Повторить тот же запрос</button>
      <button className="btn ghost" disabled={busy} onClick={()=>{setPending(null);setChosen(null);setNote('');setError('');void read.reload();}}>Сверить список без повторной отправки</button>
    </div>}
    {read.loading?<p role="status">Загружаем задания…</p>:read.error?<p role="alert">{read.error}</p>:read.data&&<>
      {!read.data.items.length&&<p>Нет заданий.</p>}
      {read.data.items.map(task=><article key={task.id} className="card stack">
        <b>{task.title}</b><span>{labels[task.state]??'Неизвестный статус'}{task.dueOn?' · до '+task.dueOn:''}</span>
        {task.instructions&&<p>{task.instructions}</p>}{task.lastNote&&<p>Последняя отметка: {task.lastNote}</p>}
        <TaskHistory path={path+'/'+task.id+'/events'}/>
        {allowed(role,task.state).map(action=><button key={action} type="button" className="btn ghost" disabled={busy||!!pending}
          onClick={()=>{setChosen({task,action});setNote('');}}>{actions[action]}</button>)}
        {chosen?.task.id===task.id&&<form className="stack" onSubmit={e=>{e.preventDefault();submit('action',path+'/'+task.id+'/action',{action:chosen.action,expectedVersion:chosen.task.version,note});}}>
          <label>Результат или причина<textarea className="field" maxLength={1000} value={note} onChange={e=>setNote(e.currentTarget.value)} required={['report','return','cancel'].includes(chosen.action)} disabled={busy||!!pending}/></label>
          <button className="btn" type="submit" disabled={busy||!!pending||chosen.task.version!==task.version}>Подтвердить: {actions[chosen.action]}</button>
          <button className="btn ghost" type="button" disabled={busy||!!pending} onClick={()=>setChosen(null)}>Назад</button>
        </form>}
      </article>)}
      {read.data.nextCursor&&<button className="btn ghost" disabled={busy||!!pending} onClick={()=>{setChosen(null);setAfter(read.data!.nextCursor);}}>Следующая страница заданий</button>}
    </>}
    {after&&<button className="btn ghost" disabled={busy||!!pending} onClick={()=>{setChosen(null);setAfter(null);}}>К первой странице заданий</button>}
    <button className="btn ghost" disabled={busy} onClick={()=>void read.reload()}>Обновить задания</button>
  </section>;
}

function TaskHistory({path}:{path:string}){
  const [open,setOpen]=useState(false);
  return <section className="stack"><button type="button" className="btn ghost small" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Скрыть историю':'История задания'}</button>
    {open&&<TaskEvents key={path} path={path}/>}</section>;
}
function TaskEvents({path}:{path:string}){
  const [before,setBefore]=useState<number|null>(null);
  const read=useStaffRead(()=>get<{items:TaskEvent[];nextBefore:number|null}>(path+(before?'?before='+before:'')),path+':'+(before??''));
  return <div className="stack">
    {read.loading?<p role="status">Загружаем историю…</p>:read.error?<p role="alert">{read.error}</p>:read.data&&<>
      {read.data.items.map(e=><div key={e.version} className="card stack">
        <b>{labels[e.state]??'Неизвестный статус'}</b><span>Версия {e.version} · {e.actorRole==='owner'?'Владелец':'Механик'} · {new Date(e.createdAt).toLocaleString('ru-RU')}</span>
        {e.note&&<p>{e.note}</p>}
      </div>)}
      {read.data.nextBefore&&<button type="button" className="btn ghost" onClick={()=>setBefore(read.data!.nextBefore)}>Более ранние события</button>}
    </>}
    {before&&<button type="button" className="btn ghost" onClick={()=>setBefore(null)}>К последним событиям</button>}
  </div>;
}
export function FleetMechanicTaskArchive({path}:{path:string}){
  const [open,setOpen]=useState(false);
  return <section className="stack"><button type="button" className="btn ghost" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Скрыть архив':'Архив заданий'}</button>
    {open&&<ArchiveList key={path} path={path}/>}</section>;
}
function ArchiveList({path}:{path:string}){
  const [after,setAfter]=useState<string|null>(null);
  const read=useStaffRead(()=>get<{items:Task[];nextCursor:string|null}>(path+(after?'?after='+encodeURIComponent(after):'')),path+':'+(after??''));
  return <section className="stack"><h3>Архив завершённых назначений</h3>
    <p className="note">Задания прежних назначений только для просмотра. Статус сохранён на момент прекращения доступа; открытая задача не означает, что работа продолжается.</p>
    {read.loading?<p role="status">Загружаем архив…</p>:read.error?<p role="alert">{read.error}</p>:read.data&&<>
      {!read.data.items.length&&<p>Архив пуст.</p>}
      {read.data.items.map(task=><article key={task.id} className="card stack">
        <b>{task.title}</b><span>{labels[task.state]??'Неизвестный статус'}{task.dueOn?' · до '+task.dueOn:''}</span>
        {task.instructions&&<p>{task.instructions}</p>}{task.lastNote&&<p>{task.lastNote}</p>}
        <TaskHistory path={path+'/'+task.id+'/events'}/>
      </article>)}
      {read.data.nextCursor&&<button type="button" className="btn ghost" onClick={()=>setAfter(read.data!.nextCursor)}>Следующая страница архива</button>}
    </>}
    {after&&<button type="button" className="btn ghost" onClick={()=>setAfter(null)}>К первой странице архива</button>}
  </section>;
}
