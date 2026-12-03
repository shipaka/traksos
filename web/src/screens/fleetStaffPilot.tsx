import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,post,getToken,onEvent} from '../api.ts';
import {createDeadlineRefreshGate,type DeadlineRefreshGate} from './fleetDefectDeadlineRefreshGate.ts';
import {createDeadlineCabinetMemory,type DeadlineCabinetMemory} from './fleetDefectDeadlineCabinetMemory.ts';
import {FleetDefectDeadlineGrantManagementPanel} from './fleetDefectDeadlineGrantManagementPanel.tsx';
import {FleetDefectDeadlineCabinetSlot} from './fleetDefectDeadlineCabinetSlot.tsx';
import {usePrivateRead} from './privateRead20261124.ts';

const root='/api/fleet/staff';
type Context={organizationId:string;membershipId:string;name:string;role:'owner'|'mechanic'};
type Invitation={id:string;organizationId:string;name:string;expiresAt:string};
type Snapshot={enabled:boolean;defectDeadlinePilot?:boolean;defectGrantManagementPilot?:boolean;contexts:Context[];invitations:Invitation[]};
type Vehicle={id:string;brand:string;model:string|null;year:number|null;plate?:string|null};
type Manage={employees:{id:string;name:string}[];vehicles:Vehicle[];grants:{id:string;membershipId:string;vehicleId:string}[];pending:{id:string;name:string;expiresAt:string}[]};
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
      if(!key||document.visibilityState==='hidden'){hide();return;}
      try{
        const data=await get<Snapshot>(root);
        if(alive&&seq===current&&getToken()===token)setState({key,show:visible(data)});
      }catch{if(alive&&seq===current)hide();}
    };
    void refresh();
    const off=onEvent(e=>{if(e.type==='fleet_staff')void refresh();});
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    for(const e of authEvents)window.addEventListener(e,hide);
    const timer=window.setInterval(refresh,20000);
    return()=>{alive=false;seq++;off();window.clearInterval(timer);
      window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);
      for(const e of authEvents)window.removeEventListener(e,hide);};
  },[key]); // account and bearer jointly fence late responses
  return !!key&&state.key===key&&state.show;
}

export function FleetStaffPilot({accountId}:{accountId:string}){
  const token=getToken();if(!token)return null;
  return <Session key={accountId+':'+token} token={token}/>;
}
function Session({token}:{token:string}){
  const [epoch,setEpoch]=useState(0),[invalid,setInvalid]=useState(false),[hidden,setHidden]=useState(document.visibilityState==='hidden');
  const [deadlineMemory]=useState(createDeadlineCabinetMemory);
  const [refreshGate]=useState(createDeadlineRefreshGate);
  const reset=()=>{refreshGate.reset();setEpoch(deadlineMemory.advance(false));};
  useLayoutEffect(()=>{
    const routine=()=>{if(refreshGate.shouldRefresh()){refreshGate.reset();setEpoch(deadlineMemory.advance(true));}};
    const invalidate=()=>{refreshGate.reset();deadlineMemory.advance(false);setInvalid(true);};
    const visibility=()=>{setHidden(document.visibilityState==='hidden');reset();};
    const off=onEvent(e=>{if(e.type==='fleet_staff')reset();});
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',reset);
    const timer=window.setInterval(routine,1000);
    return()=>{off();window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('focus',reset);for(const e of authEvents)window.removeEventListener(e,invalidate);};
  },[]);
  if(invalid||hidden||getToken()!==token)return null;
  return <Workspace key={epoch} token={token} deadlineMemory={deadlineMemory} refreshGate={refreshGate} generation={epoch} resetAccess={reset}/>;
}
function Workspace({token,deadlineMemory,refreshGate,generation,resetAccess}:{token:string;deadlineMemory:DeadlineCabinetMemory;refreshGate:DeadlineRefreshGate;generation:number;resetAccess:()=>void}){
  const beginRead=()=>deadlineMemory.isCurrent(generation)?refreshGate.begin():()=>{};
  const read=usePrivateRead(async()=>{
    const finish=beginRead();
    try{
      const data=await get<Snapshot>(root);
      deadlineMemory.retain(generation,data.enabled===true&&data.defectDeadlinePilot===true&&Array.isArray(data.contexts)?
        data.contexts.filter(c=>c&&typeof c==='object').map(c=>({organizationId:c.organizationId,membershipId:c.membershipId,audience:c.role})):[]);
      return data;
    }catch(error){deadlineMemory.retain(generation,[]);throw error;}
    finally{finish();}
  },'staff');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true);
  useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const action=async(path:string,body:unknown)=>{
    if(busy||!alive.current||getToken()!==token)return;
    setBusy(true);setError('');
    try{await post(path,body);if(alive.current&&getToken()===token)resetAccess();}
    catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Действие не выполнено');}
    finally{if(alive.current)setBusy(false);}
  };
  return <main className="stack">
    <a href="#/menu">‹ Меню</a><h1>Рабочее пространство автопарка</h1>
    <p className="note">Назначения работодателя. Личный аккаунт не меняет роль и не получает доступ к финансам.</p>
    <button className="btn ghost" type="button" onClick={resetAccess}>Обновить доступ</button>
    {read.loading?<p role="status">Проверяем назначения…</p>:read.error?<p role="alert">{read.error}</p>:
    !read.data?.enabled?<p className="empty">Рабочие пространства пока недоступны.</p>:
    <>
      {!visible(read.data)&&<p className="empty">Нет действующих назначений. Попросите владельца автопарка пригласить ваш личный аккаунт.</p>}
      {read.data.invitations.map(i=><section className="card stack" key={i.id}>
        <b>{i.name} · приглашение механика</b><span>Действует до {new Date(i.expiresAt).toLocaleString('ru-RU')}</span>
        <button className="btn" disabled={busy} onClick={()=>void action(root+'/invitations/'+i.id+'/accept',{})}>Принять приглашение</button>
      </section>)}
      {read.data.contexts.map(c=><section className="stack" key={c.membershipId}>
        {c.role==='owner'?<Owner context={c} token={token} grantManagement={read.data!.defectGrantManagementPilot===true&&read.data!.defectDeadlinePilot===true}
          beginRead={beginRead} isCurrent={()=>alive.current&&deadlineMemory.isCurrent(generation)&&getToken()===token&&!busy&&!read.loading&&
            read.data?.enabled===true&&read.data.defectGrantManagementPilot===true&&read.data.contexts.some(x=>x.membershipId===c.membershipId&&x.organizationId===c.organizationId&&x.role==='owner')}/>:
          <Mechanic context={c} leave={()=>void action(endpoint(c.organizationId)+'/members/'+c.membershipId+'/end',{reason:'Выход сотрудника'})} busy={busy}/>}
        {read.data!.defectDeadlinePilot===true&&<FleetDefectDeadlineCabinetSlot enabled memory={deadlineMemory} generation={generation} beginRead={beginRead}
          scope={{organizationId:c.organizationId,membershipId:c.membershipId,audience:c.role}}
          isCurrent={()=>alive.current&&deadlineMemory.isCurrent(generation)&&getToken()===token&&!busy&&!read.loading&&read.data?.enabled===true&&
            read.data.defectDeadlinePilot===true&&read.data.contexts.some(x=>x.membershipId===c.membershipId&&
              x.organizationId===c.organizationId&&x.role===c.role)}/>}
      </section>)}  
    </>}
    {error&&<p role="alert">{error}</p>}
  </main>;
}
function Owner({context,token,grantManagement,beginRead,isCurrent}:{context:Context;token:string;grantManagement:boolean;beginRead:()=>()=>void;isCurrent:()=>boolean}){
  const p=endpoint(context.organizationId);
  const read=usePrivateRead(()=>get<Manage>(p+'/manage'),context.membershipId);
  const [grantTarget,setGrantTarget]=useState('');
  const [phone,setPhone]=useState(''),[member,setMember]=useState(''),[vehicle,setVehicle]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const run=async(path:string,body:unknown)=>{
    if(lock.current||!alive.current||getToken()!==token)return;
    lock.current=true;setBusy(true);setError('');
    try{await post(p+path,body);if(alive.current&&getToken()===token){setPhone('');setMember('');setVehicle('');await read.reload();}}
    catch(e){if(alive.current&&getToken()===token)setError(e instanceof Error?e.message:'Действие не выполнено');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <section className="card stack"><h2>{context.name} · Сотрудники</h2>
    {read.loading?<p role="status">Загружаем сотрудников…</p>:read.error?<p role="alert">{read.error}</p>:read.data&&<>
      <form className="stack" onSubmit={e=>{e.preventDefault();void run('/invite',{phone});}}>
        <label>Телефон существующего аккаунта механика<input className="field" type="tel" value={phone} onChange={e=>setPhone(e.currentTarget.value)} required/></label>
        <button className="btn" disabled={busy||!phone.trim()} type="submit">Пригласить механика</button>
        <p className="note">Приглашение адресное, действует один час. Сотрудник принимает его после обычного входа.</p>
      </form>
      <h3>Ожидают принятия</h3>{read.data.pending.length===0&&<p>Нет приглашений.</p>}
      {read.data.pending.map(i=><div className="row" key={i.id}><span>{i.name} · до {new Date(i.expiresAt).toLocaleTimeString('ru-RU')}</span>
        <button className="btn ghost small" disabled={busy} onClick={()=>void run('/invitations/'+i.id+'/revoke',{})}>Отозвать</button></div>)}
      <h3>Механики</h3>{read.data.employees.length===0&&<p>Нет назначенных механиков.</p>}
      {read.data.employees.map(m=><div className="card stack" key={m.id}><b>{m.name}</b>
        {read.data!.grants.filter(g=>g.membershipId===m.id).map(g=><div className="row" key={g.id}>
          <span>{read.data!.vehicles.find(v=>v.id===g.vehicleId)?caption(read.data!.vehicles.find(v=>v.id===g.vehicleId)!):'Назначенная техника'}</span>
          <button className="btn ghost small" disabled={busy} onClick={()=>void run('/grants/'+g.id+'/revoke',{})}>Снять назначение</button></div>)}
        <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить доступ сотрудника к этому автопарку?'))void run('/members/'+m.id+'/end',{reason:'Отзыв владельцем'});}}>Прекратить доступ</button>
      </div>)}
      {read.data.employees.length>0&&read.data.vehicles.length>0&&<form className="stack" onSubmit={e=>{e.preventDefault();void run('/members/'+member+'/vehicles',{vehicleId:vehicle});}}>
        <label>Механик<select className="field" value={member} onChange={e=>setMember(e.currentTarget.value)} required><option value="">Выберите сотрудника</option>{read.data.employees.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Техника<select className="field" value={vehicle} onChange={e=>setVehicle(e.currentTarget.value)} required><option value="">Выберите машину</option>{read.data.vehicles.map(v=><option key={v.id} value={v.id}>{caption(v)}</option>)}</select></label>
        <button type="submit" className="btn" disabled={busy||!member||!vehicle}>Закрепить технику</button>
      </form>}
      {grantManagement&&isCurrent()&&!busy&&<section className="card stack">
        <h3>Разрешения на просмотр неисправностей</h3>
        <label>Получатель<select className="field" value={grantTarget} onChange={e=>setGrantTarget(e.currentTarget.value)}>
          <option value="">Выберите получателя</option><option value={context.membershipId}>Владелец (мой доступ)</option>
          {read.data.employees.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
        {(grantTarget===context.membershipId||read.data.employees.some(m=>m.id===grantTarget))&&
          <FleetDefectDeadlineGrantManagementPanel target={{organizationId:context.organizationId,membershipId:grantTarget,
            audience:grantTarget===context.membershipId?'owner':'mechanic'}} beginRead={beginRead} isCurrent={isCurrent}/>}
      </section>}
      <p className="note">В пилоте показано до 100 сотрудников, машин и приглашений. Только технический просмотр.</p>
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
function Mechanic({context,leave,busy}:{context:Context;leave:()=>void;busy:boolean}){
  const [after,setAfter]=useState<string|null>(null);
  const p=endpoint(context.organizationId);
  const read=usePrivateRead(()=>get<{vehicles:Vehicle[];nextCursor:string|null}>(p+'/vehicles'+(after?'?after='+encodeURIComponent(after):'')),context.membershipId+':'+(after??''));
  return <section className="card stack"><h2>{context.name} · Кабинет механика</h2><h3>Закреплённая техника</h3>
    {read.loading?<p role="status">Загружаем технику…</p>:read.error?<p role="alert">{read.error}</p>:
      read.data&&<>{!read.data.vehicles.length&&<p>Техника ещё не назначена.</p>}
        {read.data.vehicles.map(v=><div className="card" key={v.id}><b>{caption(v)}</b></div>)}
        {after&&<button className="btn ghost" onClick={()=>setAfter(null)}>К первой странице</button>}
        {read.data.nextCursor&&<button className="btn ghost" onClick={()=>setAfter(read.data!.nextCursor)}>Следующая страница</button>}
      </>}
    <p className="note">Доступны только назначенные машины и их технические характеристики. Ремонты, ТО, задания и финансовые действия в этом пилоте не подключены.</p>
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Выйти из автопарка? Для возвращения потребуется новое приглашение.'))leave();}}>Выйти из автопарка</button>
  </section>;
}
