import {useLayoutEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {incidentBatchGrant,IncidentBatchCoordinator,type BatchGrant} from './adminOwnerIncidentBatchView.ts';

type Props={grant:unknown;coordinator:IncidentBatchCoordinator;isCurrent:(grant:BatchGrant)=>boolean};
const allowed=(check:Props['isCurrent'],grant:BatchGrant)=>{try{return check(grant)===true;}catch{return false;}};
// Parent owns coordinator, durable reservation, transport and live grant.
// No capability discovery from a generic admin screen or selected row.
export function AdminOwnerIncidentBatchPanel({grant:raw,coordinator,isCurrent}:Props){
  const {me,mode}=useMe(),token=getToken();
  if(!token||!me||me.roles.length!==1||me.roles[0]!=='admin'||mode!=='admin')return null;
  const grant=incidentBatchGrant(raw,me.id);
  if(!grant||!coordinator.matches(grant)||!allowed(isCurrent,grant))return null;
  return <BatchCard key={grant.actorId+':'+grant.generation} token={token}
    grant={grant} coordinator={coordinator} isCurrent={isCurrent}/>;
}
function BatchCard({token,grant,coordinator,isCurrent}:{token:string;grant:BatchGrant;
  coordinator:IncidentBatchCoordinator;isCurrent:Props['isCurrent']}){
  const [state,setState]=useState(()=>coordinator.snapshot()),[confirmed,setConfirmed]=useState(false);
  const [limit,setLimit]=useState(10),[hidden,setHidden]=useState(false);
  const mounted=useRef(false),host=useRef<HTMLElement>(null),blocked=useRef(false);
  const latest=useRef({grant,isCurrent,token});
  const current=()=>mounted.current&&!blocked.current&&getToken()===token&&
    document.visibilityState==='visible'&&allowed(latest.current.isCurrent,latest.current.grant);
  function invalidate(){
    blocked.current=true;coordinator.invalidate();
    if(host.current)host.current.hidden=true;
    setHidden(true);setConfirmed(false);setState({status:'blocked',page:null});
  }
  useLayoutEffect(()=>{
    latest.current={grant,isCurrent,token};
    if(!allowed(isCurrent,grant)||getToken()!==token)invalidate();
  },[grant,isCurrent,token,coordinator]);
  useLayoutEffect(()=>{
    mounted.current=true;
    const unsubscribe=coordinator.subscribe(()=>{if(mounted.current&&!blocked.current)setState(coordinator.snapshot());});
    setState(coordinator.snapshot());
    function visibility(){if(document.visibilityState!=='visible')invalidate();}
    if(document.visibilityState!=='visible')invalidate();
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',invalidate);
    window.addEventListener('traksos-auth-session-change',invalidate);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{
      mounted.current=false;
      unsubscribe();
      // Do not release a pending reservation on card unmount.
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',invalidate);
      window.removeEventListener('traksos-auth-session-change',invalidate);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[coordinator,token]);
  async function run(){
    if(!current()||!coordinator.canRun()||!confirmed||state.status!=='ready')return;
    setConfirmed(false);
    const pending=coordinator.dispatch(true,limit);setState(coordinator.snapshot());
    const next=await pending;
    if(current())setState(next);
    else if(mounted.current)coordinator.invalidate();
  }
  async function recover(){
    if(!current()||!coordinator.canReceipt())return;
    setConfirmed(false);
    const next=await coordinator.recover();
    if(current())setState(next);
    else if(mounted.current)coordinator.invalidate();
  }
  if(hidden||getToken()!==token||!allowed(isCurrent,grant))return null;
  // The coordinator owns the synchronous dispatch fence even if this
  // card's render state is stale or a second card is accidentally mounted.
  const page=state.page;
  return <section ref={host} className="card stack" aria-label="Ручная проверка инцидентов">
    <b>Проверка просроченных инцидентов</b>
    <p className="note">Проверяются записи очереди и при необходимости создаются внутренние уведомления. Операции не запускаются повторно.</p>
    {page&&<div className="stack" role="status">
      <span>Проверено записей: {page.observed}</span>
      <span>Новые уведомления: {page.counts.notified}</span>
      <span>Уже уведомлены: {page.counts.alreadyNotified}</span>
      <span>Срок не наступил: {page.counts.notDue}</span>
      <span>Изменились: {page.counts.stale} · Недоступны: {page.counts.unavailable}</span>
      <span className="note">{page.scanExhausted?'Текущая выборка исчерпана. Это не подтверждает отсутствие других инцидентов.':'Есть следующая порция записей.'}
        {page.status==='partial'?' Результат частичный.':''}</span>
    </div>}
    {state.status==='ready'&&coordinator.canRun()&&<>
      <label className="stack">Записей за один проход
        <select className="field" value={limit} onChange={e=>{setLimit(Number(e.target.value));setConfirmed(false);}}>
          {[5,10,25].map(n=><option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Подтверждаю ручную проверку и возможную отправку внутренних уведомлений.</label>
      <button type="button" className="btn ghost small" disabled={!confirmed} onClick={()=>void run()}>{page?'Проверить следующую порцию':'Проверить очередь'}</button>
    </>}
    {coordinator.canReceipt()&&(state.status==='ready'||state.status==='blocked')&&<button type="button" className="btn ghost small" onClick={()=>void recover()}>Сверить сохранённый запрос</button>}
    {!coordinator.canRun()&&coordinator.canReceipt()&&<p className="note">Доступна только сверка сохранённого запроса. Запуск обработки запрещён.</p>}
    {state.status==='busy'&&<p role="status">Выполняется проверка. Не отправляйте запрос повторно.</p>}
    {state.status==='done'&&!page&&<p role="status" className="note">Запрос отменён до запуска. Для нового прохода откройте раздел заново.</p>}
    {state.status==='blocked'&&<p role="alert" className="banner warn">Продолжение недоступно. Если запрос уже был отправлен, его результат может быть неизвестен. Повторный запуск недоступен. При наличии разрешения сверьте сохранённый запрос.</p>}
  </section>;
}
