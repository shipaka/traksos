import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {get,post,getToken,onEvent} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {StaffCabinetRefreshDrafts} from './staffCabinetRefreshDraft.ts';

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
function Session({token}:{token:string}){
  const [drafts]=useState(()=>new StaffCabinetRefreshDrafts());
  const [epoch,setEpoch]=useState(0),[invalid,setInvalid]=useState(false),[hidden,setHidden]=useState(document.visibilityState==='hidden'||!navigator.onLine);
  useLayoutEffect(()=>{
    const reset=()=>{drafts.clear();setEpoch(v=>v+1);};
    const invalidate=()=>{drafts.clear();setInvalid(true);};
    const visibility=()=>{setHidden(document.visibilityState==='hidden'||!navigator.onLine);reset();};
    const off=onEvent(e=>{if(e.type==='fleet_staff')reset();});
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',reset);window.addEventListener('online',visibility);window.addEventListener('offline',visibility);
    const timer=window.setInterval(()=>setEpoch(v=>v+1),20000);
    return()=>{drafts.clear();off();window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('focus',reset);window.removeEventListener('online',visibility);window.removeEventListener('offline',visibility);for(const e of authEvents)window.removeEventListener(e,invalidate);};
  },[]);
  if(invalid||hidden||getToken()!==token)return null;
  return <Workspace key={epoch} token={token} drafts={drafts}/>;
}
function Workspace({token,drafts}:{token:string;drafts:StaffCabinetRefreshDrafts}){
  const read=usePrivateRead(()=>get<Snapshot>(root),'staff');
  useLayoutEffect(()=>{
    if(read.error||(!read.loading&&!read.data?.enabled))drafts.clear();
    else if(read.data)drafts.retain(read.data.contexts.map(c=>c.role+':'+c.membershipId));
  },[read.data,read.loading,read.error,drafts]);
  const busy=useSyncExternalStore(drafts.subscribe,drafts.getBusy);
  const [error,setError]=useState('');
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const action=async(path:string,body:unknown)=>{
    if(!alive.current||getToken()!==token||!navigator.onLine)return;
    const release=drafts.begin();if(!release)return;
    setError('');
    try{await post(path,body);if(alive.current&&getToken()===token)await read.reload();}
    catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Действие не выполнено');}
    finally{release();}
  };
  return <main className="stack">
    <a href="#/menu">‹ В меню личного аккаунта</a><h1>Рабочее пространство автопарка</h1>
    <p className="note">Назначения работодателя. Личный аккаунт сохраняется. Рабочие права определяются действующим назначением.</p>
    <button className="btn ghost" type="button" onClick={()=>void read.reload()}>Обновить доступ</button>
    {read.loading?<p role="status">Проверяем назначения…</p>:read.error?<p role="alert">{read.error}</p>:
    !read.data?.enabled?<p className="empty">Рабочие пространства пока недоступны.</p>:
    <>
      {!visible(read.data)&&<p className="empty">Нет действующих назначений. Попросите владельца автопарка пригласить ваш личный аккаунт.</p>}
      {read.data.invitations.map(i=><section className="card stack" key={i.id}>
        <b>{i.name} · приглашение: {roleNames[i.role]}</b><span>Действует до {new Date(i.expiresAt).toLocaleString('ru-RU')}</span>
        <button className="btn" disabled={busy} onClick={()=>void action(root+'/invitations/'+i.id+'/accept',{})}>Принять приглашение</button>
      </section>)}
      {read.data.contexts.map(c=>c.role==='owner'?<Owner key={c.membershipId} context={c} token={token} drafts={drafts}/>:
        c.role==='accountant'?<Accountant key={c.membershipId} context={c} drafts={drafts} leave={()=>void action(endpoint(c.organizationId)+'/members/'+c.membershipId+'/end',{reason:'Выход сотрудника'})} busy={busy}/>:
        <Mechanic key={c.membershipId} context={c} drafts={drafts} leave={()=>void action(endpoint(c.organizationId)+'/members/'+c.membershipId+'/end',{reason:'Выход сотрудника'})} busy={busy}/>)}
    </>}
    {error&&<p role="alert">{error}</p>}
  </main>;
}
type OwnerDraft={role:EmployeeRole;phone:string;member:string;vehicle:string};
const emptyOwnerDraft=():OwnerDraft=>({role:'mechanic',phone:'',member:'',vehicle:''});
function Owner({context,token,drafts}:{context:Context;token:string;drafts:StaffCabinetRefreshDrafts}){
  const p=endpoint(context.organizationId);
  const read=usePrivateRead(()=>get<Manage>(p+'/manage'),context.membershipId);
  const scope='owner:'+context.membershipId;
  const [draft,setDraft]=useState(()=>drafts.read(scope,emptyOwnerDraft()));
  const {role,phone,member,vehicle}=draft;
  const generation=drafts.generation;
  const update=(patch:Partial<OwnerDraft>)=>{if(drafts.generation!==generation)return;const next={...drafts.read(scope,draft),...patch};drafts.write(scope,next);setDraft(next);};
  const busy=useSyncExternalStore(drafts.subscribe,drafts.getBusy);
  const [error,setError]=useState('');
  useLayoutEffect(()=>{if(read.error){drafts.forget(scope);setDraft(emptyOwnerDraft());}},[read.error,drafts,scope]);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const run=async(path:string,body:unknown)=>{
    if(!alive.current||getToken()!==token||!navigator.onLine)return;
    const release=drafts.begin();if(!release)return;
    setError('');
    try{await post(p+path,body);if(alive.current&&getToken()===token){update({phone:'',member:'',vehicle:''});await read.reload();}}
    catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Действие не выполнено');}
    finally{release();}
  };
  return <section className="card stack"><h2>{context.name} · Сотрудники</h2>
    {read.loading?<p role="status">Загружаем сотрудников…</p>:read.error?<p role="alert">{read.error}</p>:read.data&&<>
      <form className="stack" onSubmit={e=>{e.preventDefault();void run('/invite',{phone,role});}}>
        <label>Телефон существующего личного аккаунта<input className="field" type="tel" value={phone} onChange={e=>update({phone:e.currentTarget.value})} required/></label>
        <label>Рабочее назначение<select className="field" value={role} onChange={e=>update({role:e.currentTarget.value==='accountant'?'accountant':'mechanic'})}><option value="mechanic">Механик</option><option value="accountant">Бухгалтер</option></select></label>
        <button className="btn" disabled={busy||!phone.trim()} type="submit">Пригласить сотрудника</button>
        <p className="note">Приглашение адресное, действует один час. Сотрудник принимает его после обычного входа.</p>
      </form>
      <h3>Ожидают принятия</h3>{read.data.pending.length===0&&<p>Нет приглашений.</p>}
      {read.data.pending.map(i=><div className="row" key={i.id}><span>{i.name} · {roleNames[i.role]} · до {new Date(i.expiresAt).toLocaleTimeString('ru-RU')}</span>
        <button className="btn ghost small" disabled={busy} onClick={()=>void run('/invitations/'+i.id+'/revoke',{})}>Отозвать</button></div>)}
      <h3>Сотрудники</h3>{read.data.employees.length===0&&<p>Нет назначенных сотрудников.</p>}
      {read.data.employees.map(m=><div className="card stack" key={m.id}><b>{m.name} · {roleNames[m.role]}</b>
        {read.data!.grants.filter(g=>g.membershipId===m.id).map(g=><div className="row" key={g.id}>
          <span>{read.data!.vehicles.find(v=>v.id===g.vehicleId)?caption(read.data!.vehicles.find(v=>v.id===g.vehicleId)!):'Назначенная техника'}</span>
          <button className="btn ghost small" disabled={busy} onClick={()=>void run('/grants/'+g.id+'/revoke',{})}>Снять назначение</button></div>)}
        <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить доступ сотрудника к этому автопарку?'))void run('/members/'+m.id+'/end',{reason:'Отзыв владельцем'});}}>Прекратить доступ</button>
      </div>)}
      {read.data.employees.some(m=>m.role==='mechanic')&&read.data.vehicles.length>0&&<form className="stack" onSubmit={e=>{e.preventDefault();void run('/members/'+member+'/vehicles',{vehicleId:vehicle});}}>
        <label>Механик<select className="field" value={member} onChange={e=>update({member:e.currentTarget.value})} required><option value="">Выберите сотрудника</option>{read.data.employees.filter(m=>m.role==='mechanic').map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Техника<select className="field" value={vehicle} onChange={e=>update({vehicle:e.currentTarget.value})} required><option value="">Выберите машину</option>{read.data.vehicles.map(v=><option key={v.id} value={v.id}>{caption(v)}</option>)}</select></label>
        <button type="submit" className="btn" disabled={busy||!member||!vehicle}>Закрепить технику</button>
      </form>}
      <p className="note">В пилоте показано до 100 сотрудников, машин и приглашений. Техника — только для механика; бухгалтер — отдельный реестр разрешённых счетов.</p>
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
function Mechanic({context,leave,busy,drafts}:{context:Context;leave:()=>void;busy:boolean;drafts:StaffCabinetRefreshDrafts}){
  const scope='mechanic:'+context.membershipId;
  const [after,setPage]=useState<string|null>(()=>drafts.read(scope,null));
  const setAfter=(value:string|null)=>{drafts.write(scope,value);setPage(value);};
  const p=endpoint(context.organizationId);
  const read=usePrivateRead(()=>get<{vehicles:Vehicle[];nextCursor:string|null}>(p+'/vehicles'+(after?'?after='+encodeURIComponent(after):'')),context.membershipId+':'+(after??''));
  useLayoutEffect(()=>{if(read.error)drafts.forget(scope);},[read.error,drafts,scope]);
  return <section className="card stack"><h2>{context.name} · Кабинет механика</h2><h3>Закреплённая техника</h3>
    {read.loading?<p role="status">Загружаем технику…</p>:read.error?<p role="alert">{read.error}</p>:
      read.data&&<>{!read.data.vehicles.length&&<p>Техника ещё не назначена.</p>}
        {read.data.vehicles.map(v=><div className="card" key={v.id}><b>{caption(v)}</b></div>)}
        {after&&<button className="btn ghost" onClick={()=>setAfter(null)}>К первой странице</button>}
        {read.data.nextCursor&&<button className="btn ghost" onClick={()=>setAfter(read.data!.nextCursor)}>Следующая страница</button>}
      </>}
    <p className="note">Доступны только назначенные машины и их технические характеристики. Ремонты, ТО, задания и финансовые действия в этом пилоте не подключены.</p>
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить назначение в автопарке? Для возвращения потребуется новое приглашение. Обычный выход в меню не прекращает доступ.'))leave();}}>Прекратить рабочее назначение</button>
  </section>;
}

type Invoice={id:string;invoiceNumber:string;amountKopecks:string;documentStatus:'issued'|'sending'|'needs_review';bankStatus:'payment_waiting'|'payment_paid'|'payment_expired'|null;issuedAt:string};
const documentLabels:Record<Invoice['documentStatus'],string>={issued:'Выставлен',sending:'Отправляется',needs_review:'Требует проверки'};
const bankLabels:Record<NonNullable<Invoice['bankStatus']>,string>={payment_waiting:'Ожидает оплаты',payment_paid:'Банк сообщил об оплате',payment_expired:'Срок оплаты истёк'};
function money(k:string){
  if(!/^[0-9]{1,19}$/.test(k))return 'Сумма недоступна';
  const n=BigInt(k);return (n/100n).toLocaleString('ru-RU')+','+(n%100n).toString().padStart(2,'0')+' ₽';
}
function Accountant({context,leave,busy,drafts}:{context:Context;leave:()=>void;busy:boolean;drafts:StaffCabinetRefreshDrafts}){
  const scope='accountant:'+context.membershipId;
  const [after,setPage]=useState<string|null>(()=>drafts.read(scope,null));
  const setAfter=(value:string|null)=>{drafts.write(scope,value);setPage(value);};
  const p=endpoint(context.organizationId);
  const read=usePrivateRead(()=>get<{invoices:Invoice[];nextCursor:string|null}>(p+'/accounting/invoices'+(after?'?after='+encodeURIComponent(after):'')),context.membershipId+':'+(after??''));
  useLayoutEffect(()=>{if(read.error)drafts.forget(scope);},[read.error,drafts,scope]);
  return <section className="card stack"><h2>{context.name} · Кабинет бухгалтера</h2><h3>Реестр счетов</h3>
    <p className="note">Только документы, явно привязанные к этой компании. Статус документа и статус оплаты показываются отдельно. Редактирование и движение денег недоступны.</p>
    {read.loading?<p role="status">Загружаем счета…</p>:read.error?<p role="alert">{read.error}</p>:
      read.data&&<>{!read.data.invoices.length&&<p>Нет счетов с подтверждённой привязкой к этому автопарку.</p>}
        {read.data.invoices.map(i=><article className="card stack" key={i.id}>
          <div className="row"><b>Счёт № {i.invoiceNumber}</b><b>{money(i.amountKopecks)}</b></div>
          <span>{documentLabels[i.documentStatus]??'Статус недоступен'} · {new Date(i.issuedAt).toLocaleDateString('ru-RU')}</span>
          <span>{i.bankStatus?bankLabels[i.bankStatus]??'Нет данных банка':'Нет данных банка об оплате'}</span>
        </article>)}
        {after&&<button className="btn ghost" onClick={()=>setAfter(null)}>К первой странице</button>}
        {read.data.nextCursor&&<button className="btn ghost" onClick={()=>setAfter(read.data!.nextCursor)}>Следующая страница</button>}
      </>}
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить назначение в автопарке? Для возвращения потребуется новое приглашение. Обычный выход в меню не прекращает доступ.'))leave();}}>Прекратить рабочее назначение</button>
  </section>;
}
