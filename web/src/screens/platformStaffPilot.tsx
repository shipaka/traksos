import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {get,post,getToken,onEvent} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {StaffCabinetRefreshDrafts} from './staffCabinetRefreshDraft.ts';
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
export function PlatformStaffPilot({accountId}:{accountId:string}){
  const token=getToken();if(!token)return null;
  return <Session key={accountId+':'+token} token={token}/>;
}
function Session({token}:{token:string}){
  const [drafts]=useState(()=>new StaffCabinetRefreshDrafts());
  const [epoch,setEpoch]=useState(0),[invalid,setInvalid]=useState(false),[hidden,setHidden]=useState(document.visibilityState==='hidden'||!navigator.onLine);
  useLayoutEffect(()=>{
    const reset=()=>{drafts.clear();setEpoch(v=>v+1);},invalidate=()=>{drafts.clear();setInvalid(true);};
    const visibility=()=>{setHidden(document.visibilityState==='hidden'||!navigator.onLine);reset();};
    const off=onEvent(e=>{if(e.type==='platform_staff_cabinet')reset();});
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',reset);window.addEventListener('online',visibility);window.addEventListener('offline',visibility);
    const timer=window.setInterval(()=>setEpoch(v=>v+1),20000);
    return()=>{drafts.clear();off();window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',reset);window.removeEventListener('online',visibility);window.removeEventListener('offline',visibility);
      for(const e of authEvents)window.removeEventListener(e,invalidate);};
  },[]);
  if(invalid||hidden||getToken()!==token)return null;
  return <Desk key={epoch} token={token} drafts={drafts}/>;
}
function Desk({token,drafts}:{token:string;drafts:StaffCabinetRefreshDrafts}){
  const access=usePrivateRead(()=>get<Discovery>(root),'platform-staff');
  useLayoutEffect(()=>{
    if(access.error||(!access.loading&&!access.data?.enabled))drafts.clear();
    else if(access.data)drafts.retain(access.data.canManage?['manage']:[]);
  },[access.data,access.loading,access.error,drafts]);
  const busy=useSyncExternalStore(drafts.subscribe,drafts.getBusy);
  const [error,setError]=useState('');
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const run=async(path:string,body:unknown,refresh:()=>Promise<void>)=>{
    if(!alive.current||getToken()!==token||!navigator.onLine)return;
    const release=drafts.begin();if(!release)return;
    setError('');
    try{await post(root+path,body);if(alive.current&&getToken()===token)await refresh();}
    catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Действие не выполнено');}
    finally{release();}
  };
  return <main className="stack"><a href="#/menu">‹ В меню личного аккаунта</a><h1>Рабочее пространство TrakSOS</h1>
    <p className="note">Внутренние назначения владельца платформы. Отдельная регистрация и права администратора не предоставляются.</p>
    <button className="btn ghost" onClick={()=>void access.reload()}>Обновить доступ</button>
    {access.loading?<p role="status">Проверяем доступ…</p>:access.error?<p role="alert">{access.error}</p>:
    !access.data?.enabled?<p className="empty">Рабочее пространство недоступно.</p>:<>
      {access.data.canManage&&<Manage run={run} busy={busy} drafts={drafts}/>}
      {!show(access.data)&&<p className="empty">Нет действующих назначений.</p>}
      {access.data.assignments.map(a=>a.state==='invited'?<section className="card stack" key={a.id}>
        <h2>Приглашение: {names[a.role]}</h2><p>Действует до {new Date(a.expiresAt).toLocaleString('ru-RU')}</p>
        <button className="btn" disabled={busy} onClick={()=>void run('/'+a.id+'/accept',{},access.reload)}>Принять назначение</button>
      </section>:a.state==='active'?<Workspace key={a.id} assignment={a} busy={busy}
        leave={()=>void run('/'+a.id+'/end',{},access.reload)}/>:null)}
    </>}
    {error&&<p role="alert">{error}</p>}
  </main>;
}
type Run=(path:string,body:unknown,refresh:()=>Promise<void>)=>Promise<void>;
type ManageDraft={phone:string;role:Role};
const emptyManageDraft=():ManageDraft=>({phone:'',role:'accountant'});
function Manage({run,busy,drafts}:{run:Run;busy:boolean;drafts:StaffCabinetRefreshDrafts}){
  const data=usePrivateRead(()=>get<{items:Assignment[]}>(root+'/manage'),'manage');
  const [draft,setDraft]=useState(()=>drafts.read('manage',emptyManageDraft()));
  const {phone,role}=draft;
  const generation=drafts.generation;
  const update=(patch:Partial<ManageDraft>)=>{if(drafts.generation!==generation)return;const next={...drafts.read('manage',draft),...patch};drafts.write('manage',next);setDraft(next);};
  useLayoutEffect(()=>{if(data.error){drafts.forget('manage');setDraft(emptyManageDraft());}},[data.error,drafts]);
  return <section className="card stack"><h2>Сотрудники платформы</h2>
    {data.loading?<p role="status">Загружаем сотрудников…</p>:data.error?<p role="alert">{data.error}</p>:data.data&&<>
    <form className="stack" onSubmit={e=>{e.preventDefault();void run('/invite',{phone,role},async()=>{update({phone:''});await data.reload();});}}>
      <label>Телефон существующего аккаунта<input type="tel" className="field" value={phone} onChange={e=>update({phone:e.currentTarget.value})} required/></label>
      <label>Должность<select className="field" value={role} onChange={e=>{const v=e.currentTarget.value;if(v==='accountant'||v==='analyst'||v==='advertiser')update({role:v});}}>
        <option value="accountant">Бухгалтер</option><option value="analyst">Аналитик</option><option value="advertiser">Рекламщик</option></select></label>
      <button className="btn" type="submit" disabled={busy||!phone.trim()}>Пригласить сотрудника</button>
    </form>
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
function Workspace({assignment:a,leave,busy}:{assignment:Assignment;leave:()=>void;busy:boolean}){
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
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить своё рабочее назначение? Для возвращения потребуется новое приглашение. Обычный выход в меню сохраняет назначение.'))leave();}}>Прекратить рабочее назначение</button>
  </section>;
}
