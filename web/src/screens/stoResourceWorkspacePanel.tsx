import {useEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {decodeResources,moscowIso,bayLabels,workLabels,type ResourceView} from './stoResourceWorkspaceView.ts';
import {StoResourceCalendarPanel} from './stoResourceCalendarPanel.tsx';
import {StoWorkerSchedulePanel} from './stoWorkerSchedulePanel.tsx';
import {localInput} from './stoResourceCalendar.ts';
import {canObserveBay,assignableBookings,canAssignWorker,validBayLabel,isObservationState} from './stoResourceForm20261209.ts';
const base='/api/service/branch-resources';
const fmt=(s:string)=>new Date(s).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
type Mode='bay'|'observe'|'plan'|'worker'|'cancelBay'|'cancelWorker'|'joint'|'replaceJoint'|'cancelJoint';
export function StoResourceWorkspacePanel({organizationId,centerId}:{organizationId:string;centerId:string}){
  const [data,setData]=useState<ResourceView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [mode,setMode]=useState<Mode>('bay'),[label,setLabel]=useState(''),[bayId,setBay]=useState(''),
    [workerId,setWorker]=useState(''),[bookingId,setBooking]=useState(''),[kind,setKind]=useState(''),
    [from,setFrom]=useState(''),[until,setUntil]=useState(''),[state,setState]=useState(''),
    [cancelId,setCancel]=useState(''),[reason,setReason]=useState('');
  const epoch=useRef(0),working=useRef(false),token=getToken();
  const valid=(n:number)=>n===epoch.current&&!!token&&token===getToken()&&!document.hidden;
  function clear(){setLabel('');setBay('');setWorker('');setBooking('');setKind('');setFrom('');setUntil('');setCancel('');setReason('');setState('');}
  async function load(n:number){
    try{
      const raw=await get<unknown>(base+'?'+new URLSearchParams({organizationId,centerId}));
      const d=decodeResources(raw,organizationId,centerId);
      if(valid(n)){setData(d);setError('');}
    }catch{if(valid(n)){setData(null);setError('Ресурсы филиала недоступны.');}}
  }
  useEffect(()=>{
    function reset(){
      ++epoch.current;setData(null);setError('');clear();working.current=false;setBusy(false);
      if(!document.hidden&&token===getToken())void load(epoch.current);
    }
    reset();document.addEventListener('visibilitychange',reset);
    window.addEventListener('traksos-auth-external-change',reset);window.addEventListener('traksos-auth-expired',reset);
    return ()=>{++epoch.current;document.removeEventListener('visibilitychange',reset);window.removeEventListener('traksos-auth-external-change',reset);window.removeEventListener('traksos-auth-expired',reset);};
  },[organizationId,centerId,token]);
  async function save(){
    if(!data||working.current||token!==getToken()||document.hidden)return;
    const scope={organizationId,centerId,periodId:data.periodId};
    let path=base+'/bay',body:unknown;
    try{
      if(mode==='bay'){
        if(!validBayLabel(label))throw Error();
        body={...scope,kind:'create',requestId:crypto.randomUUID(),label:label.trim()};
      }
      else if(mode==='observe'){
        const b=data.bays.find(x=>x.id===bayId);
        if(!b||!canObserveBay(b)||!isObservationState(state))throw Error();
        body={...scope,kind:'observe',requestId:crypto.randomUUID(),bayId,expectedObservationId:b.observationId,state,bookingId:state==='occupied'&&bookingId?bookingId:null};
      }else if(mode==='joint'||mode==='replaceJoint'||mode==='cancelJoint'){
        path=base+'/joint';
        const prior=data.jointPlans.find(p=>p.id===cancelId&&p.canChange);
        if(mode!=='joint'&&(!prior||!reason.trim()))throw Error();
        const requestId=crypto.randomUUID();
        if(mode==='cancelJoint')body={...scope,requestId,action:'cancel',priorPairId:prior!.id,reason};
        else{
          const a=moscowIso(from),b=moscowIso(until);
          const target=mode==='replaceJoint'?prior!.bookingId:bookingId;
          if(a>=b||!assignableBookings(data.bookings).some(x=>x.id===target)||
            !data.bays.some(x=>x.id===bayId)||!data.workers.some(w=>w.id===workerId&&w.kinds.some(k=>k===kind)))throw Error();
          const common={...scope,requestId,bookingId:target,bayId,workerId,workKind:kind,from:a,until:b};
          body=mode==='joint'?{...common,action:'create'}:{...common,action:'replace',priorPairId:prior!.id,reason};
        }
      }else if(mode==='plan'||mode==='worker'){
        const a=moscowIso(from),b=moscowIso(until);
        if(a>=b||!data.bookings.some(x=>x.id===bookingId))throw Error();
        const common={...scope,requestId:crypto.randomUUID(),bookingId,from:a,until:b};
        if(mode==='plan'){if(!data.bays.some(x=>x.id===bayId))throw Error();body={...common,kind:'plan',bayId};}
        else {if(!data.workers.some(w=>w.id===workerId&&w.kinds.some(k=>k===kind)))throw Error();
          path=base+'/worker/plan';body={...common,workerId,kind};}
      }else if(mode==='cancelBay'){
        if(!data.plans.some(p=>p.id===cancelId)||data.jointPlans.some(p=>p.bayPlanId===cancelId)||!reason.trim())throw Error();
        body={...scope,kind:'cancel',planId:cancelId,reason};
      }else{
        if(!data.assignments.some(p=>p.id===cancelId)||data.jointPlans.some(p=>p.assignmentId===cancelId)||!reason.trim())throw Error();
        path=base+'/worker/cancel';body={...scope,assignmentId:cancelId,reason};
      }
    }catch{setError('Проверьте выбранные ресурсы, время и обязательные поля.');return;}
    await submit(path,body);
  }
  async function submit(path:string,body:unknown){
    if(!data||working.current||!token||token!==getToken()||document.hidden)return;
    working.current=true;setBusy(true);setError('');const n=++epoch.current;
    try{await post(path,body);if(valid(n)){clear();setData(null);await load(n);}}
    catch{if(valid(n)){clear();setData(null);await load(n);if(valid(n))setError('Результат не подтверждён. Проверьте обновлённый список; автоматического повтора нет.');}}
    finally{if(valid(n)){working.current=false;setBusy(false);}}
  }
  if(!token||token!==getToken()||document.hidden)return null;
  const bookingName=(id:string)=>data?.bookings.find(b=>b.id===id)?.number??'архивная или недоступная запись';
  const bayName=(id:string)=>data?.bays.find(b=>b.id===id)?.label??'недоступный пост';
  const workerName=(id:string|null)=>data?.workers.find(w=>w.id===id)?.name??'полномочия не подтверждены';
  const separatePlans=data?.plans.filter(p=>!data.jointPlans.some(j=>j.bayPlanId===p.id))??[];
  const separateAssignments=data?.assignments.filter(a=>!data.jointPlans.some(j=>j.assignmentId===a.id))??[];
  const changeable=data?.jointPlans.filter(p=>p.canChange)??[];
  const bookings=mode==='joint'?assignableBookings(data?.bookings??[]):data?.bookings??[];
  const chosenWorker=data?.workers.find(w=>w.id===workerId);
  const chosenBay=data?.bays.find(b=>b.id===bayId);
  const needsWorker=mode==='worker'||mode==='joint'||mode==='replaceJoint';
  const unavailable=mode==='bay'?!validBayLabel(label):
    mode==='observe'?(!chosenBay||!canObserveBay(chosenBay)||!isObservationState(state)):
    mode==='cancelJoint'?(!changeable.some(p=>p.id===cancelId)||!reason.trim()):
    (needsWorker&&(!chosenWorker||!canAssignWorker(chosenWorker,kind)))||
    (mode==='joint'&&!bookings.some(b=>b.id===bookingId));
  return <section className="card stack" aria-label="Загрузка филиала">
    <b>Посты и распределение работников</b>
    <button className="btn ghost small" disabled={busy} onClick={()=>{setData(null);void load(++epoch.current);}}>Обновить</button>
    {error&&<span className="note" role="alert">{error}</span>}
    {!data&&!error&&<span className="note">Загрузка…</span>}
    {data&&<>
      <span className="note">Снимок {fmt(data.asOf)} МСК. Фактические отметки и планы различаются; свободный пост не гарантирует запись.</span>
      {data.bays.map(b=><div key={b.id} className="row" style={{justifyContent:'space-between'}}><span>{b.label}<span className="note" style={{display:'block'}}>{b.observedAt===null?'Время фактической отметки неизвестно':'Фактическая отметка: '+new Date(b.observedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК'}</span></span><b>{bayLabels[b.state]}</b></div>)}
      {!data.bays.length&&<span className="note">Нет активных постов в реестре.</span>}
      <StoResourceCalendarPanel data={data}/>
      <StoWorkerSchedulePanel key={data.periodId+':'+data.asOf} data={data} busy={busy} submit={submit}/>
      <b>Совместные назначения</b>{data.jointPlans.map(p=><div key={p.id} className="stack"><b>{bayName(p.bayId)} · {workerName(p.workerId)}</b><span className="note">№{bookingName(p.bookingId)} · {workLabels[p.kind]} · {fmt(p.from)} — {fmt(p.until)}</span><span className="note">{p.canChange?'План можно изменить до начала':'Интервал начался; изменение недоступно'}</span></div>)}
      {!data.jointPlans.length&&<span className="note">Нет текущих и будущих совместных назначений.</span>}
      <b>Отдельные планы постов</b>{!separatePlans.length&&<span className="note">Нет отдельных планов постов.</span>}{separatePlans.map(p=><div key={p.id} className="note">{bayName(p.bayId)} · №{bookingName(p.bookingId)} · {fmt(p.from)} — {fmt(p.until)}</div>)}
      <b>Отдельные назначения работников</b>{!separateAssignments.length&&<span className="note">Нет отдельных назначений работников.</span>}{separateAssignments.map(a=><div key={a.id} className="note">{workerName(a.workerId)} · №{bookingName(a.bookingId)} · {workLabels[a.kind]} · {fmt(a.from)} — {fmt(a.until)}</div>)}
      <span className="note">Назначения не подтверждают фактическое присутствие или выполнение работ.</span>
      <label>Действие<select className="field" disabled={busy} value={mode} onChange={e=>{if(mode==='bay'&&label.trim()&&!window.confirm('Сбросить несохранённое название поста?'))return;clear();setMode(e.target.value as Mode);}}>
        <option value="bay">Добавить пост</option><option value="observe">Отметить занятость</option><option value="plan">Запланировать пост</option>
        <option value="joint">Назначить пост и работника</option><option value="replaceJoint">Перенести совместное назначение</option><option value="cancelJoint" disabled={!changeable.length}>Отменить совместное назначение</option>
        <option value="worker">Назначить работника</option><option value="cancelBay">Отменить план поста</option><option value="cancelWorker">Отменить назначение</option>
      </select></label>
      {!changeable.length&&<span className="note">Нет совместных назначений, доступных для отмены.</span>}
      {mode==='bay'&&<label>Название поста<input className="field" disabled={busy} maxLength={120} value={label} aria-invalid={!validBayLabel(label)} aria-describedby={!validBayLabel(label)?'sto-bay-label-help':undefined} onChange={e=>setLabel(e.target.value)}/>{!validBayLabel(label)&&<span id="sto-bay-label-help" className="note">Введите непустое название поста.</span>}</label>}
      {(mode==='replaceJoint'||mode==='cancelJoint')&&<>
        <label>Совместное назначение<select className="field" disabled={busy} value={cancelId} onChange={e=>{
          clear();const id=e.target.value;setCancel(id);
          const p=data.jointPlans.find(x=>x.id===id);
          if(p&&mode==='replaceJoint'){setBay(p.bayId);setWorker(p.workerId??'');setBooking(p.bookingId);setKind(p.workerId?p.kind:'');setFrom(localInput(p.from));setUntil(localInput(p.until));}
        }}><option value="">Выберите</option>{data.jointPlans.filter(p=>p.canChange).map(p=><option key={p.id} value={p.id}>{bayName(p.bayId)} · №{bookingName(p.bookingId)} · {fmt(p.from)}</option>)}</select></label>
        <label>Причина<input className="field" maxLength={500} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      </>}
      {(mode==='observe'||mode==='plan'||mode==='joint'||mode==='replaceJoint')&&<label>Пост<select className="field" disabled={busy} value={bayId} onChange={e=>setBay(e.target.value)}><option value="">Выберите</option>{data.bays.map(b=><option key={b.id} value={b.id} disabled={mode==='observe'&&!canObserveBay(b)}>{b.label}{mode==='observe'&&!canObserveBay(b)?' — недоступен для отметки':''}</option>)}</select></label>}
      {mode==='observe'&&data.bays.some(b=>!canObserveBay(b))&&<span className="note">Посты с противоречивой или неподтверждённой отметкой недоступны. Обновите список для сверки.</span>}
      {mode==='observe'&&<label>Фактическое состояние<select className="field" disabled={busy} value={state} onChange={e=>{setState(e.target.value);setBooking('');}}><option value="">Выберите состояние</option><option value="free">Свободен</option><option value="occupied">Занят</option><option value="unavailable">Недоступен</option></select></label>}
      {(mode==='plan'||mode==='worker'||mode==='joint'||(mode==='observe'&&state==='occupied'))&&<label>Заявка<select className="field" disabled={busy} value={bookingId} onChange={e=>setBooking(e.target.value)}><option value="">{mode==='observe'?'Сторонний ремонт / без заявки':'Выберите'}</option>{bookings.map(b=><option key={b.id} value={b.id}>№{b.number}</option>)}</select></label>}
      {mode==='joint'&&!bookings.length&&<span className="note">Нет незавершённых заявок для совместного назначения.</span>}
      {needsWorker&&<>
        <label>Работник<select className="field" disabled={busy} value={workerId} onChange={e=>{setWorker(e.target.value);setKind('');}}><option value="">Выберите</option>{data.workers.map(w=><option key={w.id} value={w.id} disabled={!w.kinds.length}>{w.name}{!w.kinds.length?' — нет специализаций':''}</option>)}</select></label>
        {(!data.workers.some(w=>w.kinds.length)||chosenWorker&&!chosenWorker.kinds.length)&&<span className="note">Нет подходящего работника с подтверждённой специализацией.</span>}
        <label>Специализация<select className="field" disabled={busy} value={kind} onChange={e=>setKind(e.target.value)}><option value="">Выберите</option>{data.workers.find(w=>w.id===workerId)?.kinds.map(k=><option key={k} value={k}>{workLabels[k]}</option>)}</select></label>
      </>}
      {(mode==='plan'||mode==='worker'||mode==='joint'||mode==='replaceJoint')&&<>
        <label>Начало (МСК)<input className="field" type="datetime-local" disabled={busy} value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label>Окончание (МСК)<input className="field" type="datetime-local" disabled={busy} value={until} onChange={e=>setUntil(e.target.value)}/></label>
      </>}
      {(mode==='cancelBay'||mode==='cancelWorker')&&<>
        <label>Запись<select className="field" disabled={busy} value={cancelId} onChange={e=>setCancel(e.target.value)}><option value="">Выберите</option>{mode==='cancelBay'?data.plans.filter(p=>!data.jointPlans.some(j=>j.bayPlanId===p.id)).map(p=><option key={p.id} value={p.id}>{bayName(p.bayId)} · {fmt(p.from)}</option>):data.assignments.filter(a=>!data.jointPlans.some(j=>j.assignmentId===a.id)).map(a=><option key={a.id} value={a.id}>{workerName(a.workerId)} · {fmt(a.from)}</option>)}</select></label>
        <label>Причина<input className="field" maxLength={500} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      </>}
      <button className="btn" disabled={busy||unavailable} onClick={save}>Сохранить</button>
    </>}
  </section>;
}
