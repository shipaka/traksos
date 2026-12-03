import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,post,getToken,onEvent,ApiError} from '../api.ts';
import {staffCommandRequest,staffCommandReceipt,staffCommandFailure,staffCommandMessages,type StaffCommand,type StaffCommandOutcome} from './platformStaffCommandView.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {decodeStaffDiscovery,decodeStaffDirectory,decodeStaffReport,staffDirectoryPath,type StaffRole,type StaffState,type DirectoryFilter,type Assignment,type Discovery} from './platformStaffView.ts';
import {PlatformStaffOwnerOverview,PlatformStaffAssignmentHistory} from './platformStaffOwnerOverview.tsx';
import {PlatformStaffLedgerPanel} from './PlatformStaffLedgerPanel.tsx';
import {StaffLedgerMemory} from './platformStaffLedgerMemory.ts';
const root='/api/platform-staff/cabinet';
type Role=StaffRole;
const names:Record<Role,string>={accountant:'Бухгалтер',analyst:'Аналитик',advertiser:'Рекламщик'};
const stateNames:Record<StaffState,string>={current:'Текущие',active:'Принятые',blocked:'Принятые без доступа',invited:'Ожидают принятия',expired:'Истекли',ended:'Завершённые'};
const readDiscovery=async()=>decodeStaffDiscovery(await get<unknown>(root));
type Navigation={state:StaffState;role:Role|null;trail:(string|null)[]};
const initialNavigation:Navigation={state:'current',role:null,trail:[null]};
type ChangeNavigation=(next:Navigation)=>void;
const authEvents=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
const show=(x:Discovery|null)=>!!x?.enabled&&(x.canManage||x.assignments.length>0);
export function usePlatformStaffLink(accountId:string|null){
  const token=getToken(),key=accountId&&token?accountId+':'+token:'';
  const [state,setState]=useState({key:'',visible:false});
  useEffect(()=>{
    if(!key)return;
    let alive=true,seq=0;
    const hide=()=>{seq++;if(alive)setState({key,visible:false});};
    const refresh=async()=>{
      if(document.visibilityState==='hidden'||!navigator.onLine){hide();return;}
      const n=++seq;
      if(alive)setState({key,visible:false});
      try{const d=await readDiscovery();if(alive&&n===seq&&getToken()===token)setState({key,visible:show(d)});}
      catch{if(alive&&n===seq)hide();}
    };
    void refresh();
    const off=onEvent(e=>{if(e.type==='platform_staff_cabinet'||e.type==='connection_restored')void refresh();});
    window.addEventListener('focus',refresh);window.addEventListener('online',refresh);window.addEventListener('offline',hide);document.addEventListener('visibilitychange',refresh);
    for(const e of authEvents)window.addEventListener(e,hide);
    const timer=window.setInterval(refresh,20000);
    return()=>{alive=false;seq++;off();window.clearInterval(timer);window.removeEventListener('focus',refresh);
      window.removeEventListener('online',refresh);window.removeEventListener('offline',hide);document.removeEventListener('visibilitychange',refresh);for(const e of authEvents)window.removeEventListener(e,hide);};
  },[key]);
  return !!key&&state.key===key&&state.visible;
}
export function PlatformStaffPilot({accountId}:{accountId:string}){
  const token=getToken();if(!token)return null;
  return <Session key={accountId+':'+token} token={token}/>;
}
function Session({token}:{token:string}){
  const [epoch,setEpoch]=useState(0),[invalid,setInvalid]=useState(false),[hidden,setHidden]=useState(document.visibilityState==='hidden'||!navigator.onLine);
  const [navigation,setNavigation]=useState<Navigation>(initialNavigation);
  const [ledgerMemory]=useState(()=>new StaffLedgerMemory());
  const refresh=(hard:boolean)=>setEpoch(ledgerMemory.refresh(hard));
  // A refresh remounts Desk to discard all private data. The command gate
  // belongs to the enclosing session, so a remount cannot start a second POST.
  const [busy,setBusy]=useState(false),[outcome,setOutcome]=useState<StaffCommandOutcome|null>(null);
  const commandLock=useRef(false),sessionAlive=useRef(true),invalidated=useRef(false);
  const current=()=>sessionAlive.current&&!invalidated.current&&getToken()===token;
  const run=async(command:StaffCommand)=>{
    if(!current()||commandLock.current||document.visibilityState==='hidden'||!navigator.onLine)return;
    commandLock.current=true;setBusy(true);setOutcome(null);
    let result:StaffCommandOutcome='uncertain';
    try{
      const req=staffCommandRequest(command);
      result=staffCommandReceipt(command,await post<unknown>(root+req.path,req.body));
    }catch(e){result=staffCommandFailure(e instanceof ApiError?e.status:undefined);}
    finally{
      commandLock.current=false;
      if(current()){
        setBusy(false);setOutcome(result);
        if(command.kind==='invite'&&result==='invited')setNavigation(initialNavigation);
        // Read again even for ambiguous receipts; never automatically repeat POST.
        refresh(true);
      }
    }
  };
  useLayoutEffect(()=>{sessionAlive.current=true;return()=>{sessionAlive.current=false;};},[]);
  useLayoutEffect(()=>{
    const reset=()=>refresh(true),routine=()=>refresh(false),invalidate=()=>{invalidated.current=true;ledgerMemory.refresh(true);setOutcome(null);setInvalid(true);};
    const visibility=()=>{setHidden(document.visibilityState==='hidden'||!navigator.onLine);reset();};
    const off=onEvent(e=>{if(e.type==='platform_staff_cabinet'||e.type==='connection_restored')reset();});
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',reset);window.addEventListener('online',visibility);window.addEventListener('offline',visibility);
    const timer=window.setInterval(routine,20000);
    return()=>{off();window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',reset);window.removeEventListener('online',visibility);window.removeEventListener('offline',visibility);
      for(const e of authEvents)window.removeEventListener(e,invalidate);};
  },[]);
  if(invalid||hidden||getToken()!==token)return null;
  return <Desk key={epoch} generation={epoch} ledgerMemory={ledgerMemory} refreshAccess={()=>refresh(true)} navigation={navigation} changeNavigation={setNavigation} busy={busy} run={run} outcome={outcome} dismissOutcome={()=>setOutcome(null)}/>;
}
type Run=(command:StaffCommand)=>Promise<void>;
function Desk({generation,ledgerMemory,refreshAccess,navigation,changeNavigation,busy,run,outcome,dismissOutcome}:{generation:number;ledgerMemory:StaffLedgerMemory;refreshAccess:()=>void;navigation:Navigation;changeNavigation:ChangeNavigation;busy:boolean;run:Run;outcome:StaffCommandOutcome|null;dismissOutcome:()=>void}){
  const accessSerial=useRef(0);
  useLayoutEffect(()=>()=>{accessSerial.current++;},[]);
  const access=usePrivateRead(async()=>{
    const serial=++accessSerial.current;
    try{const d=await readDiscovery();if(serial===accessSerial.current)ledgerMemory.bind(generation,d);return d;}
    catch(e){if(serial===accessSerial.current)ledgerMemory.bind(generation,null);throw e;}
  },'platform-staff');
  return <main className="stack"><a href="#/menu">‹ Меню</a><h1>Рабочее пространство TrakSOS</h1>
    <p className="note">Внутренние назначения владельца платформы. Отдельная регистрация и права администратора не предоставляются.</p>
    <button className="btn ghost" onClick={refreshAccess}>Обновить доступ</button>
    {access.loading?<p role="status">Проверяем доступ…</p>:access.error?<p role="alert">{access.error}</p>:
    !access.data?.enabled?<p className="empty">Рабочее пространство недоступно.</p>:<>
      {access.data.canManage&&<Manage run={run} busy={busy} navigation={navigation} changeNavigation={changeNavigation}/>}
      {!show(access.data)&&<p className="empty">Нет действующих назначений.</p>}
      {access.data.assignments.map(a=>a.state==='invited'?<section className="card stack" key={a.id}>
        <h2>Приглашение: {names[a.role]}</h2><p>Действует до {new Date(a.expiresAt).toLocaleString('ru-RU')}</p>
        <button className="btn" disabled={busy} onClick={()=>void run({kind:'accept',id:a.id,role:a.role})}>Принять назначение</button>
        <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Отклонить это приглашение?'))void run({kind:'end',id:a.id});}}>Отклонить приглашение</button>
      </section>:a.state==='active'?<Workspace key={a.id} assignment={a} busy={busy} generation={generation} ledgerMemory={ledgerMemory}
        leave={()=>void run({kind:'end',id:a.id})}/>:null)}
    </>}
    {busy&&<p role="status">Отправляем действие…</p>}
    {outcome&&access.data?.enabled&&<section className="card stack"><p role={outcome==='rejected'||outcome==='uncertain'?'alert':'status'}>{staffCommandMessages[outcome]}</p>
      <button type="button" className="btn ghost" onClick={dismissOutcome}>Закрыть сообщение</button></section>}
  </main>;
}
function Manage({run,busy,navigation,changeNavigation}:{run:Run;busy:boolean;navigation:Navigation;changeNavigation:ChangeNavigation}){
  const filter:DirectoryFilter={state:navigation.state,role:navigation.role,cursor:navigation.trail[navigation.trail.length-1]};
  const path=staffDirectoryPath(root,filter);
  const data=usePrivateRead(async()=>decodeStaffDirectory(await get<unknown>(path),filter),path);
  const [phone,setPhone]=useState(''),[role,setRole]=useState<Role>('accountant');
  const [expanded,setExpanded]=useState<string|null>(null),[revision,setRevision]=useState(0);
  const reset=(state=navigation.state,selected=navigation.role)=>{setExpanded(null);changeNavigation({state,role:selected,trail:[null]});};
  const refresh=async()=>{setRevision(v=>v+1);await data.reload();};
  const formatDate=(s:string)=>new Date(s).toLocaleString('ru-RU');
  return <section className="card stack"><h2>Сотрудники платформы</h2>
    <p className="note">Назначения привязаны к личным аккаунтам. История сохраняется после прекращения доступа.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();void run({kind:'invite',phone,role});}}>
      <label>Телефон существующего аккаунта<input type="tel" className="field" value={phone} onChange={e=>setPhone(e.currentTarget.value)} maxLength={30} required disabled={busy}/></label>
      <label>Должность<select className="field" value={role} disabled={busy} onChange={e=>{const v=e.currentTarget.value;if(v==='accountant'||v==='analyst'||v==='advertiser')setRole(v);}}>
        <option value="accountant">Бухгалтер</option><option value="analyst">Аналитик</option><option value="advertiser">Рекламщик</option></select></label>
      <button className="btn" type="submit" disabled={busy||!phone.trim()}>Пригласить сотрудника</button>
    </form>
    <PlatformStaffOwnerOverview root={root} revision={revision} busy={busy} onSelect={reset}/>
    <h3>Реестр назначений</h3>
    <label>Статус<select className="field" value={filter.state} disabled={busy} onChange={e=>{
      const v=e.currentTarget.value;if(Object.hasOwn(stateNames,v))reset(v as StaffState);
    }}>{Object.entries(stateNames).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
    <label>Фильтр по должности<select className="field" value={filter.role??''} disabled={busy} onChange={e=>{
      const v=e.currentTarget.value;if(v===''||v==='accountant'||v==='analyst'||v==='advertiser')reset(filter.state,v||null);
    }}><option value="">Все должности</option>{Object.entries(names).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
    <button className="btn ghost" disabled={busy} onClick={()=>{reset();void refresh();}}>К началу списка</button>
    {data.loading?<p role="status">Загружаем сотрудников…</p>:data.error?<p role="alert">{data.error}</p>:data.data&&<>
      <p className="note">Страница {navigation.trail.length}. Записей на странице: {data.data.items.length}.</p>
      {!data.data.items.length&&<p className="empty">В выбранном разделе нет назначений.</p>}
      {data.data.items.map(a=><div className="card stack" key={a.id}><b>{a.name} · {names[a.role]}</b>
        <span>{a.state==='active'?'Назначение принято':a.state==='expired'?'Приглашение истекло':a.state==='ended'?'Доступ прекращён':'Ожидает принятия'}</span>
        <small>Приглашение: {formatDate(a.invitedAt)}</small>
        {a.state==='invited'&&<small>Действует до {formatDate(a.expiresAt)}</small>}
        {a.acceptedAt&&<small>Принято: {formatDate(a.acceptedAt)}</small>}
        {a.access==='blocked'&&<p role="status" className="note">Рабочий доступ сейчас недоступен: аккаунт не соответствует условиям допуска. Назначение не завершено. При необходимости отзовите его.</p>}
        {a.access==='eligible'&&<small>Аккаунт соответствует условиям допуска на момент загрузки. Наличие активной сессии не проверяется этим показателем.</small>}
        {a.endedAt&&<small>Завершено: {formatDate(a.endedAt)}</small>}
        <button type="button" className="btn ghost" aria-expanded={expanded===a.id} onClick={()=>setExpanded(expanded===a.id?null:a.id)}>{expanded===a.id?'Скрыть историю':'История назначения'}</button>
        {expanded===a.id&&<PlatformStaffAssignmentHistory root={root} id={a.id} role={a.role} revision={revision}/>}
        {a.state!=='ended'&&<button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить рабочее назначение сотрудника?'))void run({kind:'end',id:a.id});}}>{a.state==='active'?'Отозвать доступ':'Закрыть приглашение'}</button>}
      </div>)}
      <div className="row">
        <button className="btn ghost" disabled={busy||navigation.trail.length===1} onClick={()=>{setExpanded(null);changeNavigation({...navigation,trail:navigation.trail.slice(0,-1)});}}>Предыдущая</button>
        <button className="btn ghost" disabled={busy||!data.data.nextCursor} onClick={()=>{const cursor=data.data?.nextCursor;if(cursor){setExpanded(null);changeNavigation({...navigation,trail:[...navigation.trail,cursor]});}}}>Следующая</button>
      </div>
    </>}
  </section>;
}
function rub(v:string|null|undefined){
  if(!v||!/^[-]?[0-9]{1,30}$/.test(v))return 'Недоступно';
  const n=BigInt(v),a=n<0n?-n:n;
  return (n<0n?'−':'')+(a/100n).toLocaleString('ru-RU')+','+(a%100n).toString().padStart(2,'0')+' ₽';
}
function Workspace({assignment:a,leave,busy,generation,ledgerMemory}:{assignment:Assignment;leave:()=>void;busy:boolean;generation:number;ledgerMemory:StaffLedgerMemory}){
  const report=usePrivateRead(async()=>decodeStaffReport(await get<unknown>(root+'/'+a.id+'/report/'+a.role),a.role),a.id+':'+a.role);
  useEffect(()=>{if(report.error&&a.role==='accountant')ledgerMemory.forget(generation,a.id);},[report.error,a.role,a.id,generation,ledgerMemory]);
  return <section className="card stack"><h2>{names[a.role]} TrakSOS</h2>
    {report.loading?<p role="status">Загружаем рабочие данные…</p>:report.error?<p role="alert">{report.error}</p>:report.data&&<>
      {report.data.period&&<p className="note">Закрытый месяц UTC: {report.data.period.from} — {report.data.period.to} (не включая)</p>}
      {a.role==='accountant'?<><h3>Сводка существующих проводок</h3>
        <div className="card"><small>Проводки</small><h2>{report.data.data.entries}</h2></div>
        <div className="card"><small>Сальдо проводок по счёту платформы</small><h2>{rub(report.data.data.platformNet)}</h2></div>
        <div className="card"><small>Платежи клиентов</small><h2>{rub(report.data.data.clientPayments)}</h2></div>
        <div className="card"><small>Возвраты клиентам</small><h2>{rub(report.data.data.refunds)}</h2></div>
        <p className="note">Это проводки, не банковский остаток и не налоговый отчёт. Платежи и изменение реквизитов недоступны.</p>
        <PlatformStaffLedgerPanel root={root} id={a.id} generation={generation} memory={ledgerMemory}/>
      </>:a.role==='analyst'?<><h3>Общая активность</h3><div className="card"><small>Заявки за закрытый месяц</small><h2>{report.data.data.orders??'Недостаточная выборка'}</h2></div>
        <p className="note">Без персональных данных и детализации по клиентам.</p>
      </>:<><h3>Акции платформы</h3><div className="card"><small>Действующие акции комиссии</small><h2>{report.data.data.activePromotions}</h2></div>
        <p className="note">Рекламная атрибуция, расходы и конверсия пока недоступны. Акции комиссии не являются рекламной статистикой.</p>
      </>}
    </>}
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить своё рабочее назначение?'))leave();}}>Выйти из рабочего пространства</button>
  </section>;
}
