import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,post,getToken,onEvent,ApiError} from '../api.ts';
import {StaffRefreshBoundary,StaffReadError,StaffOfflineNotice,StaffWorkspaceHeader,useStaffRead,useStaffReadFocus} from './staffCabinetRefresh.tsx';
import {uncertainStaffWrite,staffDate} from './staffRecovery20261209.ts';
import {FleetMechanicTaskPanel,FleetMechanicTaskArchive} from './fleetMechanicTaskPanel.tsx';

const root='/api/fleet/staff';
type EmployeeRole='mechanic'|'accountant';
type Context={organizationId:string;membershipId:string;name:string;role:'owner'|EmployeeRole};
const roleNames:Record<EmployeeRole,string>={mechanic:'Механик',accountant:'Бухгалтер'};
type Invitation={id:string;organizationId:string;name:string;expiresAt:string;role:EmployeeRole};
type Snapshot={enabled:boolean;contexts:Context[];invitations:Invitation[]};
type Vehicle={id:string;brand:string;model:string|null;year:number|null;plate?:string|null};
type Manage={employees:{id:string;name:string;role:EmployeeRole}[];vehicles:Vehicle[];grants:{id:string;membershipId:string;vehicleId:string}[];pending:{id:string;name:string;expiresAt:string;role:EmployeeRole}[]};
const endpoint=(org:string)=>root+'/organizations/'+encodeURIComponent(org);
const authEvents=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
const caption=(v:Vehicle)=>[v.brand,v.model,v.year,v.plate].filter(Boolean).join(' · ');
const visible=(s:Snapshot|null)=>!!s?.enabled&&(s.contexts.length>0||s.invitations.length>0);

// Menu presence is derived from live authorized membership, never local role
// selection. Only a generic personal-account entry; registration is untouched.
export function useFleetStaffLink(accountId:string|null){
  const token=getToken();
  const key=accountId&&token?accountId+':'+token:'';
  const [state,setState]=useState<{key:string;show:boolean}>({key:'',show:false});
  useEffect(()=>{
    if(!key)return;
    let alive=true,seq=0;
    const hide=()=>{seq++;if(alive)setState({key,show:false});};
    const refresh=async()=>{
      const current=++seq;
      if(!key||document.visibilityState==='hidden'||!navigator.onLine){hide();return;}
      try{
        const data=await get<Snapshot>(root);
        if(alive&&seq===current&&getToken()===token)setState({key,show:visible(data)});
      }catch{if(alive&&seq===current)hide();}
    };
    void refresh();
    const off=onEvent(e=>{if(e.type==='fleet_staff')void refresh();});
    window.addEventListener('focus',refresh);window.addEventListener('online',refresh);window.addEventListener('offline',hide);
    document.addEventListener('visibilitychange',refresh);
    for(const e of authEvents)window.addEventListener(e,hide);
    const timer=window.setInterval(refresh,20000);
    return()=>{alive=false;seq++;off();window.clearInterval(timer);
      window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);window.removeEventListener('offline',hide);document.removeEventListener('visibilitychange',refresh);
      for(const e of authEvents)window.removeEventListener(e,hide);};
  },[key]); // account and bearer jointly fence late responses
  return !!key&&state.key===key&&state.show;
}

export function FleetStaffPilot({accountId}:{accountId:string}){
  const token=getToken();if(!token)return null;
  return <Session key={accountId+':'+token} token={token}/>;
}
type MechanicSelection={scopeId:string;after:string|null;anchor?:HTMLElement|null;offset?:number};
function mechanicScrollRoot(anchor:HTMLElement):Element|null{
  for(let parent=anchor.parentElement;parent&&parent!==document.body&&parent!==document.documentElement;parent=parent.parentElement){
    if(/^(auto|scroll|overlay)$/.test(getComputedStyle(parent).overflowY)&&parent.scrollHeight>parent.clientHeight)return parent;
  }
  return document.scrollingElement;
}
function mechanicViewport(anchor:HTMLElement){
  const root=mechanicScrollRoot(anchor);
  const page=root===document.scrollingElement;
  const top=page?0:(root?.getBoundingClientRect().top??0)+(root?.clientTop??0);
  return {root,top,bottom:top+(page?window.innerHeight:(root?.clientHeight??window.innerHeight))};
}
function Session({token}:{token:string}){
  const [epoch,setEpoch]=useState(0),[pulse,setPulse]=useState(0),[invalid,setInvalid]=useState(false),[hidden,setHidden]=useState(document.visibilityState==='hidden'||!navigator.onLine);
  const selection=useRef(new Map<string,MechanicSelection>());
  useLayoutEffect(()=>{
    const focusRefresh=()=>{
      // Capture only a currently visible selected assignment, before the hard read.
      // No DOM, account data or offset survives a session/visibility/fleet reset.
      let captured=false;
      for(const entry of selection.current.values()){
        delete entry.offset;
        const anchor=entry.anchor;
        if(captured||!anchor?.isConnected||!anchor.getClientRects().length)continue;
        const bounds=anchor.getBoundingClientRect(),viewport=mechanicViewport(anchor);
        if(bounds.bottom>viewport.top&&bounds.top<viewport.bottom){
          entry.offset=bounds.top-viewport.top;captured=true;
        }
      }
      // Ordinary focus rechecks permissions without dropping a same-scope draft.
      // An open mechanic card still remounts to restore its verified position.
      if(selection.current.size===0)setPulse(v=>v+1);
      else setEpoch(v=>v+1);
    };
    const reset=()=>{selection.current.clear();setEpoch(v=>v+1);};
    const invalidate=()=>{selection.current.clear();setInvalid(true);};
    const visibility=()=>{setHidden(document.visibilityState==='hidden'||!navigator.onLine);reset();};
    const off=onEvent(e=>{if(e.type==='fleet_staff')reset();});
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',focusRefresh);window.addEventListener('online',visibility);window.addEventListener('offline',visibility);
    const timer=window.setInterval(()=>setPulse(n=>n+1),20000);
    return()=>{off();window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('focus',focusRefresh);window.removeEventListener('online',visibility);window.removeEventListener('offline',visibility);for(const e of authEvents)window.removeEventListener(e,invalidate);};
  },[]);
  if(invalid||getToken()!==token)return null;
  if(hidden)return !navigator.onLine&&document.visibilityState!=='hidden'?<StaffOfflineNotice title="Рабочее пространство автопарка"/>:null;
  return <StaffRefreshBoundary pulse={pulse}><Workspace key={epoch} token={token} selection={selection.current}/></StaffRefreshBoundary>;
}
function Workspace({token,selection}:{token:string;selection:Map<string,MechanicSelection>}){
  const draftScope=useRef<HTMLDivElement>(null);
  const read=useStaffRead(()=>get<Snapshot>(root),'staff',true,draftScope);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const action=async(path:string,body:unknown)=>{
    if(lock.current||!alive.current||getToken()!==token||!navigator.onLine)return;
    lock.current=true;setBusy(true);setError('');
    try{await post(path,body);if(alive.current&&getToken()===token)await read.reload();}
    catch{if(alive.current&&getToken()===token){setError(uncertainStaffWrite);await read.reload();}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <div ref={draftScope} className="tr-staff-workspace stack">
    <StaffWorkspaceHeader title="Рабочее пространство автопарка" reload={read.reload} checking={read.loading}/>
    {read.loading&&<p role="status">Проверяем назначения…</p>}
    {read.error?<StaffReadError error={read.error} reload={read.reload}/>:!read.data?.enabled?(!read.loading&&<p className="empty">Рабочие пространства пока недоступны.</p>):
    <div hidden={read.loading} style={read.loading?{display:'none'}:undefined}>
      {!visible(read.data)&&<p className="empty">Нет действующих назначений. Попросите владельца автопарка пригласить ваш личный аккаунт.</p>}
      {read.data.invitations.map(i=><section className="card stack" key={i.id}>
        <b>{i.name} · приглашение: {roleNames[i.role]}</b><span>Действует до {new Date(i.expiresAt).toLocaleString('ru-RU')}</span>
        <button className="btn" disabled={busy} onClick={()=>void action(root+'/invitations/'+i.id+'/accept',{})}>Принять приглашение</button>
      </section>)}
      {read.data.contexts.map(c=>c.role==='owner'?<Owner key={c.organizationId+':'+c.membershipId+':'+c.role} context={c} token={token}/>:
        c.role==='accountant'?<Accountant key={c.organizationId+':'+c.membershipId+':'+c.role} context={c} leave={()=>void action(endpoint(c.organizationId)+'/members/'+c.membershipId+'/end',{reason:'Выход сотрудника'})} busy={busy}/>:
        <Mechanic key={c.organizationId+':'+c.membershipId+':'+c.role} context={c} selection={selection} leave={()=>void action(endpoint(c.organizationId)+'/members/'+c.membershipId+'/end',{reason:'Выход сотрудника'})} busy={busy}/>)}
    </div>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
function Owner({context,token}:{context:Context;token:string}){
  const p=endpoint(context.organizationId);
  const read=useStaffRead(()=>get<Manage>(p+'/manage'),context.membershipId,true);
  const [role,setRole]=useState<EmployeeRole>('mechanic');
  const [inviteUncertain,setInviteUncertain]=useState(false);
  const [phone,setPhone]=useState(''),[member,setMember]=useState(''),[vehicle,setVehicle]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const run=async(path:string,body:unknown)=>{
    if(lock.current||!alive.current||getToken()!==token||!navigator.onLine)return;
    lock.current=true;setBusy(true);setError('');
    try{await post(p+path,body);if(alive.current&&getToken()===token){if(path==='/invite'){setPhone('');setInviteUncertain(false);}if(path.endsWith('/vehicles')){setMember('');setVehicle('');}await read.reload();}}
    catch(e){if(alive.current&&getToken()===token){if(path==='/invite'&&e instanceof ApiError&&e.status===400){setError(e.message);setInviteUncertain(false);}else{if(path==='/invite')setInviteUncertain(true);setError(uncertainStaffWrite);await read.reload();}}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <section className="card stack"><h2>{context.name} · Сотрудники</h2>
    {read.loading&&<p role="status">Загружаем сотрудников…</p>}
    {read.error?<StaffReadError error={read.error} reload={read.reload}/>:read.data&&<div className="stack" hidden={read.loading} style={read.loading?{display:"none"}:undefined}>
      <form className="stack" onSubmit={e=>{e.preventDefault();if(!inviteUncertain&&!read.loading&&!read.error)void run('/invite',{phone,role});}}>
        <label>Телефон существующего личного аккаунта<input className="field" type="tel" data-staff-draft-focus="" disabled={busy||inviteUncertain} value={phone} onChange={e=>setPhone(e.currentTarget.value)} required/></label>
        <label>Рабочее назначение<select className="field" disabled={busy||inviteUncertain} value={role} onChange={e=>setRole(e.currentTarget.value==='accountant'?'accountant':'mechanic')}><option value="mechanic">Механик</option><option value="accountant">Бухгалтер</option></select></label>
        <button className="btn" disabled={busy||inviteUncertain||read.loading||!phone.trim()} type="submit">Пригласить сотрудника</button>
        {inviteUncertain&&<div role="alert" className="stack"><p>Сверьте список приглашений и сотрудников. Сервер не раскрывает телефон получателя в списке. Повтор не выполняется автоматически.</p><button type="button" className="btn ghost" disabled={busy||read.loading||!!read.error} onClick={()=>{setPhone('');setInviteUncertain(false);}}>Очистить черновик после сверки</button></div>}
        <p className="note">Приглашение адресное, действует один час. Сотрудник принимает его после обычного входа.</p>
        <p className="note">Несохранённые номер и роль могут сброситься при уходе со страницы, потере сети или повторной проверке рабочего назначения, даже если доступ не изменился. Перед новым приглашением проверьте список.</p>
      </form>
      <h3>Ожидают принятия</h3>{read.data.pending.length===0&&<p>Нет приглашений.</p>}
      {read.data.pending.map(i=><div className="row" key={i.id}><span>{i.name} · {roleNames[i.role]} · до {new Date(i.expiresAt).toLocaleTimeString('ru-RU')}</span>
        <button className="btn ghost small" disabled={busy} onClick={()=>{if(confirm('Отозвать приглашение: '+i.name+' · '+roleNames[i.role]+'? Доступ по нему не будет выдан.'))void run('/invitations/'+i.id+'/revoke',{});}}>Отозвать</button></div>)}
      <h3>Сотрудники</h3>{read.data.employees.length===0&&<p>Нет назначенных сотрудников.</p>}
      {read.data.employees.map(m=><div className="card stack" key={m.id}><b>{m.name} · {roleNames[m.role]}</b>
        {read.data!.grants.filter(g=>g.membershipId===m.id).map(g=><div className="card stack" key={g.id}>
          <span>{read.data!.vehicles.find(v=>v.id===g.vehicleId)?caption(read.data!.vehicles.find(v=>v.id===g.vehicleId)!):'Назначенная техника'}</span>
          <FleetMechanicTaskPanel path={p+'/grants/'+g.id+'/tasks'} role="owner"/>
          <button className="btn ghost small" disabled={busy} onClick={()=>{const v=read.data!.vehicles.find(v=>v.id===g.vehicleId);if(confirm('Снять закрепление '+(v?caption(v):'техники')+' у сотрудника '+m.name+'?'))void run('/grants/'+g.id+'/revoke',{});}}>Снять назначение</button></div>)}
        <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить доступ сотрудника к этому автопарку?'))void run('/members/'+m.id+'/end',{reason:'Отзыв владельцем'});}}>Прекратить доступ</button>
      </div>)}
      {read.data.employees.some(m=>m.role==='mechanic')&&read.data.vehicles.length>0&&<form className="stack" onSubmit={e=>{e.preventDefault();if(!busy&&!read.loading&&!read.data!.grants.some(g=>g.membershipId===member&&g.vehicleId===vehicle))void run('/members/'+member+'/vehicles',{vehicleId:vehicle});}}>
        <label>Механик<select className="field" disabled={busy} value={member} onChange={e=>setMember(e.currentTarget.value)} required><option value="">Выберите сотрудника</option>{read.data.employees.filter(m=>m.role==='mechanic').map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Техника<select className="field" disabled={busy} value={vehicle} onChange={e=>setVehicle(e.currentTarget.value)} required><option value="">Выберите машину</option>{read.data.vehicles.map(v=><option key={v.id} value={v.id}>{caption(v)}</option>)}</select></label>
        <button type="submit" className="btn" disabled={busy||read.loading||!member||!vehicle||read.data.grants.some(g=>g.membershipId===member&&g.vehicleId===vehicle)}>Закрепить технику</button>
        {member&&vehicle&&read.data.grants.some(g=>g.membershipId===member&&g.vehicleId===vehicle)&&<p role="status">Эта техника уже закреплена за сотрудником.</p>}
      </form>}
      <FleetMechanicTaskArchive path={p+'/tasks/archive'}/>
      <p className="note">В пилоте показано до 100 сотрудников, машин и приглашений. Техника — только для механика; бухгалтер — отдельный реестр разрешённых счетов.</p>
    </div>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
function Mechanic({context,leave,busy,selection}:{context:Context;leave:()=>void;busy:boolean;selection:Map<string,MechanicSelection>}){
  const selectionKey=JSON.stringify([context.organizationId,context.membershipId]);
  const [after,setAfter]=useState<string|null>(()=>selection.get(selectionKey)?.after??null);
  const [selected,setSelectedState]=useState<string|null>(()=>selection.get(selectionKey)?.scopeId??null);
  const setSelected=(scopeId:string|null)=>{
    if(scopeId)selection.set(selectionKey,{scopeId,after});
    else selection.delete(selectionKey);
    setSelectedState(scopeId);
  };
  const restorePosition=(scopeId:string,confirmed:boolean)=>{
    const remembered=selection.get(selectionKey);
    if(!remembered||remembered.scopeId!==scopeId||remembered.after!==after)return;
    if(!confirmed){delete remembered.offset;return;}
    const anchor=remembered.anchor,offset=remembered.offset;
    if(offset===undefined||!anchor?.isConnected||!anchor.getClientRects().length)return;
    const viewport=mechanicViewport(anchor);
    if(!viewport.root)return;
    delete remembered.offset;
    const delta=anchor.getBoundingClientRect().top-viewport.top-offset;
    if(Number.isFinite(delta))viewport.root.scrollTop+=delta;
  };
  const p=endpoint(context.organizationId);
  const read=useStaffRead(()=>get<{vehicles:(Vehicle&{scopeId:string})[];nextCursor:string|null}>(p+'/vehicles'+(after?'?after='+encodeURIComponent(after):'')),context.membershipId+':'+(after??''),true);
  const focus=useStaffReadFocus(read,context.membershipId+':'+(after??''));
  useEffect(()=>{
    if(read.loading)return;
    if(read.error||!read.data||!read.data.vehicles.some(v=>v.scopeId===selected)){
      selection.delete(selectionKey);
      setSelectedState(null);
    }
  },[read.loading,read.error,read.data,selected,selection,selectionKey]);
  return <section className="card stack"><h2>{context.name} · Кабинет механика</h2><h3 tabIndex={-1} ref={focus.heading}>Закреплённая техника</h3>
    {read.loading&&<p role="status">Загружаем технику…</p>}
    {read.error?<StaffReadError error={read.error} reload={focus.reload} retryRef={focus.retry}/>:
      read.data&&<div className="stack" hidden={read.loading} style={read.loading?{display:"none"}:undefined}>{!read.data.vehicles.length&&<p>Техника ещё не назначена.</p>}
        {read.data.vehicles.map(v=><div className="card stack" key={v.scopeId} ref={node=>{
          const remembered=selection.get(selectionKey);
          if(remembered?.scopeId===v.scopeId)remembered.anchor=node;
        }}><b>{caption(v)}</b>
          <span className="note">Назначение · {v.scopeId.slice(-8)}</span>
          <button className="btn ghost" type="button" aria-expanded={selected===v.scopeId} onClick={()=>setSelected(selected===v.scopeId?null:v.scopeId)}>{selected===v.scopeId?'Закрыть карточку':'Открыть карточку техники'}</button>
          {selected===v.scopeId&&<MechanicVehicleCard key={v.scopeId} path={p+'/vehicles/'+encodeURIComponent(v.id)} scopeId={v.scopeId} onOverviewReady={confirmed=>restorePosition(v.scopeId,confirmed)} reloadVehicles={()=>{setSelected(null);void read.reload();}}/>}
        </div>)}
        {read.data.nextCursor&&<button className="btn ghost" onClick={()=>{setSelected(null);setAfter(read.data!.nextCursor);}}>Следующая страница</button>}
      </div>}
    {after&&<button className="btn ghost" onClick={()=>{setSelected(null);setAfter(null);}}>К первой странице</button>}
    <p className="note">Доступны назначенные машины и заявки с даты текущего закрепления. Это история обращений, не подтверждение фактического ремонта, ТО или выдачи диагностической карты. Внутренние задания не являются актом ремонта или допуском машины к эксплуатации. Дефектные ведомости и финансовые действия пока не подключены.</p>
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить назначение в автопарке? Для возвращения потребуется новое приглашение. Обычный выход в меню не прекращает доступ.'))leave();}}>Прекратить рабочее назначение</button>
  </section>;
}

type VehicleOverview={
  scopeId:string;
  tasks:{assigned:number;inProgress:number;awaitingOwner:number;accepted:number;cancelled:number;nextDueOn:string|null};
  history:{orders:number;inspections:number;latestAt:string|null};
};
function MechanicVehicleCard({path,scopeId,reloadVehicles,onOverviewReady}:{path:string;scopeId:string;reloadVehicles:()=>void;onOverviewReady:(confirmed:boolean)=>void}){
  const read=useStaffRead(()=>get<VehicleOverview>(path+'/overview'),scopeId,true);
  const [historyOpen,setHistoryOpen]=useState(false),[historyAfter,setHistoryAfter]=useState<string|null>(null);
  const data=read.data?.scopeId===scopeId?read.data:null;
  useLayoutEffect(()=>{
    if(!read.loading)onOverviewReady(!read.error&&!!data);
  },[read.loading,read.error,data,onOverviewReady]);
  return <section className="stack" aria-label="Карточка техники">
    {read.loading&&<p role="status">Проверяем карточку техники…</p>}
    {read.error?<div role="alert">{read.error}<button className="btn ghost" onClick={()=>void read.reload()}>Повторить загрузку карточки</button></div>:
      !data?(!read.loading&&<div className="stack"><p role="alert">Назначение изменилось. Обновите список техники.</p><button className="btn ghost" onClick={reloadVehicles}>Обновить список техники</button></div>):
      <div className="stack" hidden={read.loading} style={read.loading?{display:'none'}:undefined}>
        <h3>Состояние рабочих заданий</h3>
        <div className="card stack">
          <div className="row"><span>Назначено</span><b>{data.tasks.assigned}</b></div>
          <div className="row"><span>В работе</span><b>{data.tasks.inProgress}</b></div>
          <div className="row"><span>Ожидают подтверждения</span><b>{data.tasks.awaitingOwner}</b></div>
          <div className="row"><span>Принято владельцем</span><b>{data.tasks.accepted}</b></div>
          <div className="row"><span>Отменено</span><b>{data.tasks.cancelled}</b></div>
          <p>Ближайший срок открытого задания: {data.tasks.nextDueOn??'Не указан'}</p>
        </div>
        <FleetMechanicTaskPanel path={path+'/tasks'} role="mechanic" expectedScope={scopeId} onChanged={()=>void read.reload()}/>
        <h3>Технические обращения</h3>
        <div className="card stack">
          <div className="row"><span>Заявки на сервис</span><b>{data.history.orders}</b></div>
          <div className="row"><span>Заявки на техосмотр</span><b>{data.history.inspections}</b></div>
          <p>Последнее обращение: {data.history.latestAt?new Date(data.history.latestAt).toLocaleString('ru-RU'):'Нет обращений'}</p>
        </div>
        <button className="btn ghost" type="button" aria-expanded={historyOpen} onClick={()=>{setHistoryOpen(!historyOpen);setHistoryAfter(null);}}>{historyOpen?'Скрыть заявки':'Заявки и техосмотры'}</button>
        {historyOpen&&<MechanicHistory path={path+'/history'} scopeId={scopeId} after={historyAfter} setAfter={setHistoryAfter}/>}
        <p className="note">Сроки ТО, дефектные ведомости и состояние допуска к эксплуатации в этой карточке пока недоступны. Срок задания — не срок ТО.</p>
        <button className="btn ghost" onClick={()=>void read.reload()}>Обновить карточку</button>
      </div>}
  </section>;
}

type TechnicalHistory={id:string;source:'order'|'inspection';number:number|null;service:string;status:string;result:string|null;createdAt:string};
const technicalService:Record<string,string>={electric:'Электрика',diag:'Диагностика',air:'Пневматика',autonomy:'Автономный отопитель',tyre:'Шиномонтаж',tow:'Эвакуация',consult:'Консультация',inspection:'Техосмотр',other:'Другое обращение'};
const technicalStatus:Record<string,string>={searching:'Поиск исполнителя',accepted:'Принята',en_route:'В пути',arrived:'На месте',working:'В работе',awaiting_confirmation:'Ожидает подтверждения',awaiting_owner:'Ожидает владельца',completed:'Завершена',cancelled:'Отменена',no_performer:'Исполнитель не найден',submitted:'Подана',in_review:'На проверке',need_documents:'Ожидает документов',sent_to_partner:'Передана партнёру',rejected:'Отклонена'};
const technicalResult:Record<string,string>={solved:'Проблема решена',cause_found:'Причина найдена',not_found:'Причина не найдена'};
function MechanicHistory({path,scopeId,after,setAfter}:{path:string;scopeId:string;after:string|null;setAfter:(cursor:string|null)=>void}){
  const read=useStaffRead(async()=>{const result=await get<{scopeId:string;items:TechnicalHistory[];nextCursor:string|null}>(path+(after?'?after='+encodeURIComponent(after):''));if(result.scopeId!==scopeId)throw Error('Назначение изменилось. Обновите список техники.');return result;},scopeId+':'+(after??''));
  return <section className="stack" aria-label="Технические обращения">
    <h3>История технических обращений</h3>
    {read.loading?<p role="status">Загружаем обращения…</p>:read.error?<div role="alert">{read.error}<button className="btn ghost" onClick={()=>void read.reload()}>Повторить загрузку</button></div>:read.data&&<>
      {!read.data.items.length&&<p>Нет обращений за период текущего назначения.</p>}
      {read.data.items.map(row=><article className="card stack" key={row.source+':'+row.id}>
        <b>{technicalService[row.service]??'Другое обращение'}{row.number!=null?' № '+row.number:''}</b>
        <span>{technicalStatus[row.status]??'Статус недоступен'} · {new Date(row.createdAt).toLocaleString('ru-RU')}</span>
        {row.result&&technicalResult[row.result]&&<span>{technicalResult[row.result]}</span>}
      </article>)}
      {read.data.nextCursor&&<button className="btn ghost" onClick={()=>setAfter(read.data!.nextCursor)}>Следующая страница обращений</button>}
    </>}
    {after&&<button className="btn ghost" onClick={()=>setAfter(null)}>К первой странице обращений</button>}
  </section>;
}

type Invoice={id:string;invoiceNumber:string;amountKopecks:string;documentStatus:'issued'|'sending'|'needs_review';bankStatus:'payment_waiting'|'payment_paid'|'payment_expired'|null;issuedAt:string};
const documentLabels:Record<Invoice['documentStatus'],string>={issued:'Выставлен',sending:'Отправляется',needs_review:'Требует проверки'};
const bankLabels:Record<NonNullable<Invoice['bankStatus']>,string>={payment_waiting:'Ожидает оплаты',payment_paid:'Банк сообщил об оплате',payment_expired:'Срок оплаты истёк'};
function money(k:string){
  if(!/^[0-9]{1,19}$/.test(k))return 'Сумма недоступна';
  const n=BigInt(k);return (n/100n).toLocaleString('ru-RU')+','+(n%100n).toString().padStart(2,'0')+' ₽';
}
function Accountant({context,leave,busy}:{context:Context;leave:()=>void;busy:boolean}){
  const [cursors,setCursors]=useState<(string|null)[]>([null]);
  const after=cursors[cursors.length-1];
  const p=endpoint(context.organizationId);
  const read=useStaffRead(()=>get<{invoices:Invoice[];nextCursor:string|null}>(p+'/accounting/invoices'+(after?'?after='+encodeURIComponent(after):'')),context.membershipId+':'+(after??''));
  const focus=useStaffReadFocus(read,context.membershipId+':'+(after??''));
  return <section className="card stack"><h2>{context.name} · Кабинет бухгалтера</h2><h3 tabIndex={-1} ref={focus.heading}>Реестр счетов</h3>
    <p className="note">Только документы, явно привязанные к этой компании. Статус документа и статус оплаты показываются отдельно. Редактирование и движение денег недоступны.</p>
    {read.loading?<p role="status">Загружаем счета…</p>:read.error?<StaffReadError error={read.error} reload={focus.reload} retryRef={focus.retry}/>:
      read.data&&<>{!read.data.invoices.length&&<p className="empty">Нет счетов с подтверждённой привязкой к этому автопарку.</p>}
        {read.data.invoices.map(i=><article className="card stack" key={i.id}>
          <div className="row"><b>Счёт № {i.invoiceNumber}</b><b>{money(i.amountKopecks)}</b></div>
          <span>{documentLabels[i.documentStatus]??'Статус недоступен'} · {staffDate(i.issuedAt)}</span>
          <span>{i.bankStatus?bankLabels[i.bankStatus]??'Нет данных банка':'Нет данных банка об оплате'}</span>
        </article>)}
        {read.data.nextCursor&&!cursors.includes(read.data.nextCursor)&&<button className="btn ghost" onClick={()=>{
          const next=read.data!.nextCursor;
          if(next)setCursors(old=>old[old.length-1]===after&&!old.includes(next)?[...old,next]:old);
        }}>Следующая страница</button>}
      </>}
    <p role="status">Страница {cursors.length}</p>
    {after&&<><button className="btn ghost" disabled={read.loading} onClick={()=>setCursors(old=>old[old.length-1]===after&&old.length>1?old.slice(0,-1):old)}>Предыдущая страница</button><button className="btn ghost" disabled={read.loading} onClick={()=>setCursors([null])}>К первой странице</button></>}
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить назначение в автопарке? Для возвращения потребуется новое приглашение. Обычный выход в меню не прекращает доступ.'))leave();}}>Прекратить рабочее назначение</button>
  </section>;
}
