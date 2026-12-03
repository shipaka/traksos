import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,post,getToken,onEvent} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {ObservedLtvStaffWorkspace} from './observedLtvStaffWorkspace.tsx';
const root='/api/platform-staff/cabinet';
type Role='accountant'|'analyst'|'advertiser';
const names:Record<Role,string>={accountant:'Бухгалтер',analyst:'Аналитик',advertiser:'Рекламщик'};
type Assignment={id:string;role:Role;state:'invited'|'active'|'ended'|'expired';expiresAt:string;name?:string};
type Discovery={enabled:boolean;canManage:boolean;assignments:Assignment[]};
type Report={role:Role;period:{from:string;to:string}|null;data:Record<string,string|null>;attribution?:string};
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
      try{const d=await get<Discovery>(root);if(alive&&n===seq&&getToken()===token)setState({key,visible:show(d)});}
      catch{if(alive&&n===seq)hide();}
    };
    void refresh();
    const off=onEvent(e=>{if(e.type==='platform_staff_cabinet')void refresh();});
    window.addEventListener('focus',refresh);window.addEventListener('online',refresh);window.addEventListener('offline',hide);document.addEventListener('visibilitychange',refresh);
    for(const e of authEvents)window.addEventListener(e,hide);
    const timer=window.setInterval(refresh,20000);
    return()=>{alive=false;seq++;off();window.clearInterval(timer);window.removeEventListener('focus',refresh);
      window.removeEventListener('online',refresh);window.removeEventListener('offline',hide);document.removeEventListener('visibilitychange',refresh);for(const e of authEvents)window.removeEventListener(e,hide);};
  },[key]);
  return !!key&&state.key===key&&state.visible;
}
export function PlatformStaffPilot({accountId,ltvEnabled=false}:{accountId:string;ltvEnabled?:boolean}){
  const token=getToken();if(!token)return null;
  return <Session key={accountId+':'+token} token={token} ltvEnabled={ltvEnabled}/>;
}
function Session({token,ltvEnabled}:{token:string;ltvEnabled:boolean}){
  const [epoch,setEpoch]=useState(0),[invalid,setInvalid]=useState(false),[hidden,setHidden]=useState(document.visibilityState==='hidden'||!navigator.onLine);
  useLayoutEffect(()=>{
    const reset=()=>setEpoch(v=>v+1),invalidate=()=>setInvalid(true);
    const visibility=()=>{setHidden(document.visibilityState==='hidden'||!navigator.onLine);reset();};
    const off=onEvent(e=>{if(e.type==='platform_staff_cabinet')reset();});
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',reset);window.addEventListener('online',visibility);window.addEventListener('offline',visibility);
    const timer=window.setInterval(reset,20000);
    return()=>{off();window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',reset);window.removeEventListener('online',visibility);window.removeEventListener('offline',visibility);
      for(const e of authEvents)window.removeEventListener(e,invalidate);};
  },[]);
  if(invalid||hidden||getToken()!==token)return null;
  return <Desk key={epoch} token={token} epoch={epoch} ltvEnabled={ltvEnabled}/>;
}
function Desk({token,epoch,ltvEnabled}:{token:string;epoch:number;ltvEnabled:boolean}){
  const access=usePrivateRead(()=>get<Discovery>(root),'platform-staff');
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const alive=useRef(true),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const run=async(path:string,body:unknown,refresh:()=>Promise<void>)=>{
    if(lock.current||!alive.current||getToken()!==token)return;
    lock.current=true;setBusy(true);setError('');
    try{await post(root+path,body);if(alive.current&&getToken()===token)await refresh();}
    catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Действие не выполнено');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <main className="stack"><a href="#/menu">‹ Меню</a><h1>Рабочее пространство TrakSOS</h1>
    <p className="note">Внутренние назначения владельца платформы. Отдельная регистрация и права администратора не предоставляются.</p>
    <button className="btn ghost" onClick={()=>void access.reload()}>Обновить доступ</button>
    {access.loading?<p role="status">Проверяем доступ…</p>:access.error?<p role="alert">{access.error}</p>:
    !access.data?.enabled?<p className="empty">Рабочее пространство недоступно.</p>:<>
      {access.data.canManage&&<Manage run={run} busy={busy}/>}
      {!show(access.data)&&<p className="empty">Нет действующих назначений.</p>}
      {access.data.assignments.map(a=>a.state==='invited'?<section className="card stack" key={a.id}>
        <h2>Приглашение: {names[a.role]}</h2><p>Действует до {new Date(a.expiresAt).toLocaleString('ru-RU')}</p>
        <button className="btn" disabled={busy} onClick={()=>void run('/'+a.id+'/accept',{},access.reload)}>Принять назначение</button>
      </section>:a.state==='active'?<Workspace key={a.id} assignment={a} busy={busy} ltvEnabled={ltvEnabled} token={token} epoch={epoch}
        leave={()=>void run('/'+a.id+'/end',{},access.reload)}/>:null)}
    </>}
    {error&&<p role="alert">{error}</p>}
  </main>;
}
type Run=(path:string,body:unknown,refresh:()=>Promise<void>)=>Promise<void>;
function Manage({run,busy}:{run:Run;busy:boolean}){
  const data=usePrivateRead(()=>get<{items:Assignment[]}>(root+'/manage'),'manage');
  const [phone,setPhone]=useState(''),[role,setRole]=useState<Role>('accountant');
  return <section className="card stack"><h2>Сотрудники платформы</h2>
    <form className="stack" onSubmit={e=>{e.preventDefault();void run('/invite',{phone,role},data.reload);}}>
      <label>Телефон существующего аккаунта<input type="tel" className="field" value={phone} onChange={e=>setPhone(e.currentTarget.value)} required/></label>
      <label>Должность<select className="field" value={role} onChange={e=>{const v=e.currentTarget.value;if(v==='accountant'||v==='analyst'||v==='advertiser')setRole(v);}}>
        <option value="accountant">Бухгалтер</option><option value="analyst">Аналитик</option><option value="advertiser">Рекламщик</option></select></label>
      <button className="btn" type="submit" disabled={busy||!phone.trim()}>Пригласить сотрудника</button>
    </form>
    {data.loading?<p role="status">Загружаем сотрудников…</p>:data.error?<p role="alert">{data.error}</p>:data.data&&<>
      {!data.data.items.length&&<p>Нет назначений.</p>}
      {data.data.items.map(a=><div className="card stack" key={a.id}><b>{a.name} · {names[a.role]}</b>
        <span>{a.state==='active'?'Доступ действует':a.state==='expired'?'Приглашение истекло':'Ожидает принятия'}</span>
        <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить рабочий доступ сотрудника?'))void run('/'+a.id+'/end',{},data.reload);}}>Отозвать доступ</button>
      </div>)}
    </>}
  </section>;
}
function rub(v:string|null|undefined){
  if(!v||!/^[-]?[0-9]{1,30}$/.test(v))return 'Недоступно';
  const n=BigInt(v),a=n<0n?-n:n;
  return (n<0n?'−':'')+(a/100n).toLocaleString('ru-RU')+','+(a%100n).toString().padStart(2,'0')+' ₽';
}
function Workspace({assignment:a,leave,busy,ltvEnabled,token,epoch}:{assignment:Assignment;leave:()=>void;busy:boolean;ltvEnabled:boolean;token:string;epoch:number}){
  const report=usePrivateRead(()=>get<Report>(root+'/'+a.id+'/report/'+a.role),a.id+':'+a.role);
  return <section className="card stack"><h2>{names[a.role]} TrakSOS</h2>
    {report.loading?<p role="status">Загружаем рабочие данные…</p>:report.error?<p role="alert">{report.error}</p>:report.data&&<>
      {report.data.period&&<p className="note">Закрытый месяц UTC: {report.data.period.from} — {report.data.period.to} (не включая)</p>}
      {a.role==='accountant'?<><h3>Сводка существующих проводок</h3>
        <div className="card"><small>Проводки</small><h2>{report.data.data.entries}</h2></div>
        <div className="card"><small>Сальдо проводок по счёту платформы</small><h2>{rub(report.data.data.platformNet)}</h2></div>
        <div className="card"><small>Платежи клиентов</small><h2>{rub(report.data.data.clientPayments)}</h2></div>
        <div className="card"><small>Возвраты клиентам</small><h2>{rub(report.data.data.refunds)}</h2></div>
        <p className="note">Это проводки, не банковский остаток и не налоговый отчёт. Платежи и изменение реквизитов недоступны.</p>
      </>:a.role==='analyst'?<><h3>Общая активность</h3><div className="card"><small>Заявки за закрытый месяц</small><h2>{report.data.data.orders??'Недостаточная выборка'}</h2></div>
        <p className="note">Без персональных данных и детализации по клиентам.</p>
      </>:<><h3>Акции платформы</h3><div className="card"><small>Действующие акции комиссии</small><h2>{report.data.data.activePromotions}</h2></div>
        <p className="note">Рекламная атрибуция, расходы и конверсия пока недоступны. Акции комиссии не являются рекламной статистикой.</p>
      </>}
    </>}
    {a.role==='analyst'&&report.data?.role==='analyst'&&!report.loading&&!report.error&&
      <ObservedLtvStaffWorkspace enabled={ltvEnabled} assignment={a}
        context={{sessionEpoch:JSON.stringify([a.id,epoch]),sessionToken:token}}/>}
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить своё рабочее назначение?'))leave();}}>Выйти из рабочего пространства</button>
  </section>;
}
