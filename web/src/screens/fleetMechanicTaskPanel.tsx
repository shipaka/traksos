import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {fleetTaskReceiptSlot,fleetTaskReceiptStore,type TaskReceiptHint} from './fleetTaskReceiptStore.ts';
import {ApiError,get,post,getToken} from '../api.ts';
import {taskDueLabel,pastTaskDue,taskHistoryTime,taskFilterMatches,taskNoteFields,validTaskPostResult,checkedTaskReceipt,type TaskFilter,type TaskCommand} from './fleetMechanicTaskPresentation20261209.ts';
import {useStaffRead} from './staffCabinetRefresh.tsx';
type State='assigned'|'in_progress'|'reported_done'|'accepted'|'cancelled';
type Task={id:string;title:string;instructions:string;dueOn:string|null;state:State;version:number;lastNote:string};
type Action='start'|'report'|'accept'|'return'|'cancel';
const labels:Record<State,string>={assigned:'Назначено',in_progress:'В работе',reported_done:'Ожидает подтверждения',accepted:'Принято владельцем',cancelled:'Отменено'};
const actions:Record<Action,string>={start:'Начать',report:'Сообщить о выполнении',accept:'Принять результат',return:'Вернуть в работу',cancel:'Отменить'};
const allowed=(role:'owner'|'mechanic',s:State):Action[]=>role==='mechanic'?(s==='assigned'?['start']:s==='in_progress'?['report']:[]):s==='reported_done'?['accept','return','cancel']:s==='assigned'||s==='in_progress'?['cancel']:[];
type Pending=TaskCommand&{url:string};
type TaskEvent={version:number;state:State;note:string;actorRole:'owner'|'mechanic';createdAt:string};
export function FleetMechanicTaskPanel({path,role,expectedScope,onChanged}:{path:string;role:'owner'|'mechanic';expectedScope?:string;onChanged?:()=>void}){
  return <ScopedFleetMechanicTaskPanel key={JSON.stringify([path,role,expectedScope??null,getToken()])} path={path} role={role} expectedScope={expectedScope} onChanged={onChanged}/>;
}
function ScopedFleetMechanicTaskPanel({path,role,expectedScope,onChanged}:{path:string;role:'owner'|'mechanic';expectedScope?:string;onChanged?:()=>void}){
  const [open,setOpen]=useState(false);
  const [visited,setVisited]=useState(false);
  return <section className="stack"><button type="button" className="btn ghost" aria-expanded={open} onClick={()=>{setVisited(true);setOpen(v=>!v);}}>{open?'Скрыть задания':'Рабочие задания'}</button>
    {visited&&<div hidden={!open} style={!open?{display:'none'}:undefined}><TaskList path={path} role={role} expectedScope={expectedScope} onChanged={onChanged}/></div>}</section>;
}
function TaskList({path,role,expectedScope,onChanged}:{path:string;role:'owner'|'mechanic';expectedScope?:string;onChanged?:()=>void}){
  const token=getToken();
  const [after,setAfter]=useState<string|null>(null);
  const read=useStaffRead(async()=>{const result=await get<{scopeId:string;items:Task[];nextCursor:string|null}>(path+(after?'?after='+encodeURIComponent(after):''));if(expectedScope&&result.scopeId!==expectedScope)throw Error('Назначение изменилось. Обновите список техники.');return result;},path+':'+(expectedScope??'')+':'+(after??''),true);
  const [title,setTitle]=useState(''),[instructions,setInstructions]=useState(''),[dueOn,setDueOn]=useState('');
  const [note,setNote]=useState(''),[chosen,setChosen]=useState<{task:Task;action:Action}|null>(null);
  const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),lock=useRef(false);
  const [filter,setFilter]=useState<TaskFilter>('all');
  const [versionConflict,setVersionConflict]=useState(false);
  const actionOpener=useRef<HTMLButtonElement|null>(null),actionHeading=useRef<HTMLHeadingElement|null>(null);
  const titleErrorId=useId();
  useLayoutEffect(()=>{if(chosen)actionHeading.current?.focus();},[chosen?.task.id,chosen?.action]);
  const scope=read.data?.scopeId??null;
  const [recovery,setRecovery]=useState<{scope:string;slot:string;hint:TaskReceiptHint|null}|null>(null);
  const [recoveryError,setRecoveryError]=useState('');
  const currentScope=useRef(scope);
  useLayoutEffect(()=>{currentScope.current=scope;return()=>{currentScope.current=null;};},[scope]);
  useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const isCurrent=(expected:string)=>alive.current&&getToken()===token&&currentScope.current===expected;
  useEffect(()=>{
    let active=true;setRecovery(null);setRecoveryError('');setPending(null);setChosen(null);setNote('');setError('');setTitle('');setInstructions('');setDueOn('');setVersionConflict(false);setFilter('all');
    if(!scope||!token)return;
    const fence=()=>active&&isCurrent(scope);
    void (async()=>{
      try{
        const slot=await fleetTaskReceiptSlot(token,scope,role);
        const hint=await fleetTaskReceiptStore(slot,{kind:'read'},fence);
        if(fence())setRecovery({scope,slot,hint});
      }catch(e){if(fence())setRecoveryError(e instanceof Error?e.message:'Журнал подтверждений недоступен');}
    })();
    return()=>{active=false;};
  },[scope,token,role]);
  const ready=recovery?.scope===scope&&!!scope&&!read.loading&&!read.error;
  const hint=ready?recovery!.hint:null;
  const blocked=!ready||!!hint||!!pending||busy;
  const discardNote=()=>!chosen||!note.length||confirm('Несохранённая заметка будет удалена. Продолжить?');
  const closeAction=()=>{if(!discardNote())return false;setChosen(null);setNote('');return true;};
  const visibleTasks=read.data?.items.filter(task=>taskFilterMatches(task.state,filter))??[];
  const currentConflictTask=versionConflict&&chosen?read.data?.items.find(t=>t.id===chosen.task.id):undefined;
  const clearHint=async(reqId:string)=>{
    if(!recovery||!scope||recovery.scope!==scope)throw Error('Назначение изменилось');
    const next=await fleetTaskReceiptStore(recovery.slot,{kind:'clear',requestId:reqId},()=>isCurrent(scope));
    if(isCurrent(scope))setRecovery({...recovery,hint:next});
  };
  const send=async(req:Pending)=>{
    if(lock.current||!ready||!recovery||!scope||!navigator.onLine||!token||!isCurrent(scope))return;
    lock.current=true;setBusy(true);setError('');setVersionConflict(false);
    try{
      const id=String(req.body.requestId);
      const reserved=await fleetTaskReceiptStore(recovery.slot,{kind:'reserve',requestId:id},()=>isCurrent(scope));
      if(!isCurrent(scope))return;
      setRecovery({...recovery,hint:reserved});
      if(reserved?.requestId!==id){setPending(null);throw Error('Есть другой неподтверждённый запрос. Сначала проверьте его.');}
      setPending(req);
      const result=await post<unknown>(req.url,req.body);
      if(!isCurrent(scope))return;
      if(!validTaskPostResult(result,req))throw Error('Ответ не подтверждает именно это действие. Проверьте подтверждение на сервере.');
      await clearHint(id);
      if(isCurrent(scope)){
        setPending(null);setChosen(null);setNote('');
        if(req.kind==='create'){setTitle('');setInstructions('');setDueOn('');setAfter(null);}
        await read.reload();
        if(isCurrent(scope))onChanged?.();
      }
    }catch(e){if(isCurrent(scope)){if(e instanceof ApiError&&e.status===409&&e.code==='task_version_changed')setVersionConflict(true);setError(e instanceof Error?e.message:'Не получено подтверждение действия');}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  const checkReceipt=async()=>{
    if(!hint||!ready||!scope||lock.current||!navigator.onLine||!token||!isCurrent(scope))return;
    const id=hint.requestId;
    lock.current=true;setBusy(true);setError('');
    try{
      const receipt=await get<unknown>(path+'/receipts/'+encodeURIComponent(id));
      if(!isCurrent(scope))return;
      const verdict=checkedTaskReceipt(receipt,id,scope,pending);
      if(verdict==='invalid')throw Error('Неверное подтверждение или назначение изменилось');
      if(verdict==='confirmed'){
        await clearHint(id);
        if(!isCurrent(scope))return;
        setPending(null);setChosen(null);setNote('');setVersionConflict(false);
        if(pending?.kind==='create'){setTitle('');setInstructions('');setDueOn('');setAfter(null);}
        await read.reload();
        if(isCurrent(scope))onChanged?.();
      }else setError('Запись пока не подтверждена сервером. Это не означает, что запрос не выполнен. '+(pending&&!versionConflict?'Можно проверить снова или повторить тот же запрос.':'Проверьте снова или сверяйте список вручную; повторная отправка недоступна.'));
    }catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Подтверждение недоступно');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  const submit=(kind:'create'|'action',url:string,body:Record<string,unknown>,taskId?:string)=>{
    if(blocked||lock.current)return;
    if(typeof crypto?.randomUUID!=='function'){setError('Не удалось создать безопасный ключ запроса');return;}
    void send({url,kind,taskId,body:{...body,requestId:crypto.randomUUID()}});
  };
  return <section className="stack" aria-label="Рабочие задания">
    <h3>Рабочие задания</h3>
    <p className="note">Только действующее назначение. Принятие результата — внутренний рабочий статус, не документ о ремонте, безопасности или оплате.</p>
    {role==='owner'&&scope&&recovery?.scope===scope&&!read.loading&&!read.error&&<form className="stack" onSubmit={e=>{e.preventDefault();if(blocked||!title.trim())return;if(dueOn&&pastTaskDue(dueOn)&&!confirm('Срок уже прошёл по МСК. Назначить задание с этой датой?'))return;submit('create',path,{title,instructions,dueOn:dueOn||null});}}>
      <label>Название задания<input className="field" required aria-invalid={!!title&&!title.trim()} aria-describedby={title&&!title.trim()?titleErrorId:undefined} maxLength={160} value={title} disabled={blocked} onChange={e=>setTitle(e.currentTarget.value)}/></label>
      {!!title&&!title.trim()&&<p id={titleErrorId} role="alert">Название не может состоять только из пробелов.</p>}
      <label>Что необходимо сделать<textarea className="field" maxLength={2000} value={instructions} disabled={blocked} onChange={e=>setInstructions(e.currentTarget.value)}/></label>
      <label>Срок (необязательно)<input className="field" type="date" value={dueOn} disabled={blocked} onChange={e=>setDueOn(e.currentTarget.value)}/></label>
      {dueOn&&pastTaskDue(dueOn)&&<p role="status">Срок уже прошёл по МСК. Для назначения потребуется подтверждение.</p>}
      <button className="btn" type="submit" disabled={!title.trim()||blocked}>Назначить задание</button>
    </form>}
    {error&&<p role="alert">{error}</p>}
    {recoveryError&&<p role="alert">{recoveryError}. Отправка недоступна до восстановления журнала.</p>}
    {hint&&<div className="card stack"><p>Есть запрос без подтверждения. Сначала проверьте его на сервере. После перезапуска доступна только сверка, без автоматической отправки.</p>
      <button className="btn ghost" disabled={busy} onClick={()=>void checkReceipt()}>Проверить подтверждение на сервере</button>
      {pending&&!versionConflict&&String(pending.body.requestId)===hint.requestId&&<button className="btn ghost" disabled={busy} onClick={()=>void send(pending)}>Повторить тот же запрос</button>}
      {versionConflict&&<div className="stack"><p role="alert">Версия задания изменилась. Не повторяйте старое действие.</p><button className="btn ghost" disabled={busy} onClick={()=>void read.reload()}>Перечитать текущую версию и сравнить</button>{chosen&&<p>Исходная версия: {chosen.task.version}. Текущая: {currentConflictTask?.version??'не найдена на странице'}.</p>}{note&&<p style={{whiteSpace:'pre-wrap'}}>Несохранённая заметка: {note}</p>}</div>}
      <button className="btn ghost" disabled={busy} onClick={()=>{if(lock.current||!scope||!isCurrent(scope))return;if(!confirm('Сервер мог выполнить запрос. Удаление отметки не отменяет действие. Вы проверили список и хотите продолжить?'))return;lock.current=true;setBusy(true);void clearHint(hint.requestId).then(()=>{setPending(null);setChosen(null);setNote('');setError('');setVersionConflict(false);void read.reload();}).catch(e=>setError(String(e))).finally(()=>{lock.current=false;if(alive.current)setBusy(false);});}}>Убрать отметку после ручной сверки</button>
    </div>}
    {read.loading&&<p role="status">Загружаем задания…</p>}
    {read.error?<p role="alert">{read.error}</p>:read.data&&<div key={scope} className="stack" hidden={read.loading} style={read.loading?{display:"none"}:undefined}>
      <label>Статус на этой странице<select className="field" value={filter} disabled={blocked} onChange={e=>{const next=e.currentTarget.value as TaskFilter;if(chosen&&!taskFilterMatches(chosen.task.state,next)&&!closeAction())return;setFilter(next);}}><option value="all">Все</option><option value="work">К работе</option><option value="review">На проверке</option><option value="closed">Закрытые</option></select></label>
      {!read.data.items.length&&<p>{role==='mechanic'?'Заданий нет. Их назначает владелец автопарка.':'Заданий нет. Назначьте рабочее задание выше.'}</p>}
      {!!read.data.items.length&&!visibleTasks.length&&<p>На этой странице нет заданий с выбранным статусом.</p>}
      {visibleTasks.map(task=><article key={task.id} className="card stack">
        <b>{task.title}</b><span>{labels[task.state]??'Неизвестный статус'}{taskDueLabel(task.dueOn,task.state)}</span>
        {task.instructions&&<p>{task.instructions}</p>}{task.lastNote&&<p>Последняя отметка: {task.lastNote}</p>}
        <TaskHistory path={path+'/'+task.id+'/events'}/>
        {allowed(role,task.state).map(action=><button key={action} type="button" className="btn ghost" disabled={blocked}
          onClick={e=>{if(chosen?.task.id===task.id&&chosen.action===action){actionHeading.current?.focus();return;}if(!discardNote())return;actionOpener.current=e.currentTarget;setChosen({task,action});setNote('');}}>{actions[action]}</button>)}
        {chosen?.task.id===task.id&&<form className="stack" onSubmit={e=>{e.preventDefault();submit('action',path+'/'+task.id+'/action',{action:chosen.action,expectedVersion:chosen.task.version,note},task.id);}}>
          <h4 ref={actionHeading} tabIndex={-1}>{actions[chosen.action]}</h4>
          <label>{taskNoteFields[chosen.action].label}<textarea className="field" maxLength={1000} value={note} onChange={e=>setNote(e.currentTarget.value)} required={taskNoteFields[chosen.action].required} disabled={blocked}/></label><p className="note">{taskNoteFields[chosen.action].hint}</p>
          <button className="btn" type="submit" disabled={blocked||chosen.task.version!==task.version||(taskNoteFields[chosen.action].required&&!note.trim())}>Подтвердить: {actions[chosen.action]}</button>
          <button className="btn ghost" type="button" disabled={blocked} onClick={()=>{if(closeAction())actionOpener.current?.focus();}}>Назад</button>
        </form>}
      </article>)}
      {read.data.nextCursor&&<button className="btn ghost" disabled={blocked} onClick={()=>{if(closeAction())setAfter(read.data!.nextCursor);}}>Следующая страница заданий</button>}
    </div>}
    {after&&<button className="btn ghost" disabled={blocked} onClick={()=>{if(closeAction())setAfter(null);}}>К первой странице заданий</button>}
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
    {read.loading?<p role="status">Загружаем историю…</p>:read.error?<><p role="alert">{read.error}</p><button className="btn ghost" onClick={()=>void read.reload()}>Повторить загрузку истории</button></>:read.data&&<>
      {!read.data.items.length&&<p>{before?'Более ранних событий нет.':'История пока пуста.'}</p>}
      {read.data.items.map(e=><div key={e.version} className="card stack">
        <b>{labels[e.state]??'Неизвестный статус'}</b><span>Версия {e.version} · {e.actorRole==='owner'?'Владелец':'Механик'} · {taskHistoryTime(e.createdAt)}</span>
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
    {read.loading?<p role="status">Загружаем архив…</p>:read.error?<><p role="alert">{read.error}</p><button className="btn ghost" onClick={()=>void read.reload()}>Повторить загрузку архива</button></>:read.data&&<>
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
