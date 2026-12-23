import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,post,getToken,onEvent,ApiError} from '../api.ts';
import {StaffRefreshBoundary,StaffReadError,StaffOfflineNotice,StaffWorkspaceHeader,useStaffRead,useStaffReadFocus} from './staffCabinetRefresh.tsx';
import {uncertainStaffWrite,staffPeriod,staffCount,partialStaffAccounting,staffAnalystBreakdownConsistent,staffInvitationDeadline} from './staffRecovery20261209.ts';
const root='/api/platform-staff/cabinet';
type Role='accountant'|'analyst'|'advertiser';
const names:Record<Role,string>={accountant:'Бухгалтер',analyst:'Аналитик',advertiser:'Рекламщик'};
type Assignment={id:string;role:Role;state:'invited'|'active'|'ended'|'expired';expiresAt:string;name?:string};
type Discovery={enabled:boolean;canManage:boolean;assignments:Assignment[]};
type Report={role:Role;period:{from:string;to:string}|null;data:Record<string,string|null>;attribution?:string;calculatedAt?:string};
function checkedReport(value:unknown,role:Role):Report{
  if(!value||typeof value!=='object')throw Error('Сервер вернул неполный отчёт. Повторите загрузку.');
  const r=value as Partial<Report>;
  if(r.role!==role||!r.data||typeof r.data!=='object'||Array.isArray(r.data)||
    (role!=='advertiser'&&!staffPeriod(r.period))||
    Object.values(r.data).some(v=>v!==null&&typeof v!=='string'))
    throw Error('Сервер вернул неполный отчёт. Повторите загрузку.');
  const keys=role==='accountant'?['entries','platformNet','clientPayments','refunds']:
    role==='analyst'?['orders','completedOrders','unfulfilledOrders','otherOrders']:
    ['activePromotions','scheduledPromotions','endedPromotions','disabledPromotions'];
  if(keys.some(k=>!Object.hasOwn(r.data!,k)))throw Error('Сервер вернул неполный отчёт. Повторите загрузку.');
  const counts=role==='accountant'?['entries','platformEntries','clientPaymentEntries','clientRefundEntries']:keys;
  if(counts.some(k=>r.data![k]!=null&&!staffCount(r.data![k])))throw Error('Сервер вернул некорректное количество. Повторите загрузку.');
  if(role==='analyst'&&!staffAnalystBreakdownConsistent(r.data!))
    throw Error('Показатели отчёта не согласованы: разбивка не совпадает с общим числом заявок. Повторите загрузку.');
  return r as Report;
}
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
  const [epoch,setEpoch]=useState(0),[pulse,setPulse]=useState(0),[invalid,setInvalid]=useState(false),[hidden,setHidden]=useState(document.visibilityState==='hidden'||!navigator.onLine);
  useLayoutEffect(()=>{
    const reset=()=>setEpoch(v=>v+1),invalidate=()=>setInvalid(true);
    const focusRefresh=()=>{if(navigator.onLine&&document.visibilityState==='visible')setPulse(v=>v+1);};
    const visibility=()=>{setHidden(document.visibilityState==='hidden'||!navigator.onLine);reset();};
    const off=onEvent(e=>{if(e.type==='platform_staff_cabinet')reset();});
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',focusRefresh);window.addEventListener('online',visibility);window.addEventListener('offline',visibility);
    const timer=window.setInterval(()=>setPulse(n=>n+1),20000);
    return()=>{off();window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',focusRefresh);window.removeEventListener('online',visibility);window.removeEventListener('offline',visibility);
      for(const e of authEvents)window.removeEventListener(e,invalidate);};
  },[]);
  if(invalid||getToken()!==token)return null;
  if(hidden)return !navigator.onLine&&document.visibilityState!=='hidden'?<StaffOfflineNotice title="Рабочее пространство TrakSOS"/>:null;
  return <StaffRefreshBoundary pulse={pulse}><Desk key={epoch} token={token}/></StaffRefreshBoundary>;
}
function Desk({token}:{token:string}){
  const draftScope=useRef<HTMLDivElement>(null);
  const access=useStaffRead(()=>get<Discovery>(root),'platform-staff',true,draftScope);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const alive=useRef(true),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const run=async(path:string,body:unknown,refresh:()=>Promise<void>)=>{
    if(lock.current||!alive.current||getToken()!==token||!navigator.onLine)return false;
    lock.current=true;setBusy(true);setError('');
    try{await post(root+path,body);if(alive.current&&getToken()===token)await refresh();return true;}
    catch(e){if(alive.current&&getToken()===token){if(path==='/invite'&&e instanceof ApiError&&e.status===400){setError(e.message);return 'invalid' as const;}setError(uncertainStaffWrite);await refresh();}return false;}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <div ref={draftScope} className="tr-staff-workspace stack">
    <StaffWorkspaceHeader title="Рабочее пространство TrakSOS" reload={access.reload} checking={access.loading}/>
    {access.loading&&<p role="status">Проверяем доступ…</p>}
    {access.error?<StaffReadError error={access.error} reload={access.reload}/>:!access.data?.enabled?(!access.loading&&<p className="empty">Рабочее пространство недоступно.</p>):<div hidden={access.loading} style={access.loading?{display:'none'}:undefined}>
      {access.data.canManage&&<Manage run={run} busy={busy}/>}
      {!show(access.data)&&<p className="empty">Нет действующих назначений.</p>}
      {access.data.assignments.map(a=>a.state==='invited'?<section className="card stack" key={a.id}>
        <h2>Приглашение: {names[a.role]}</h2><p>{staffInvitationDeadline(a.expiresAt)}</p>
        <button className="btn staff-accept-invitation" disabled={busy} onClick={()=>void run('/'+a.id+'/accept',{},access.reload)}>Принять назначение</button>
      </section>:a.state==='active'?<Workspace key={a.id+':'+a.role} assignment={a} busy={busy}
        leave={()=>void run('/'+a.id+'/end',{},access.reload)}/>:null)}
    </div>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
type Run=(path:string,body:unknown,refresh:()=>Promise<void>)=>Promise<boolean|'invalid'>;
function Manage({run,busy}:{run:Run;busy:boolean}){
  const [page,setPage]=useState(1);
  const data=useStaffRead(async()=>{
    const result=await get<{items:Assignment[];page:number;pageSize:number;total:number}>(root+'/manage?page='+page);
    if(!result||result.page!==page||result.pageSize!==30||!Number.isSafeInteger(result.total)||result.total<0||
       !Array.isArray(result.items)||result.items.length>result.pageSize)
      throw Error('Список назначений не подтвердился. Повторите загрузку.');
    return result;
  },'manage:'+page);
  const [phone,setPhone]=useState(''),[role,setRole]=useState<Role>('accountant'),[inviteUncertain,setInviteUncertain]=useState(false);
  const invite=async()=>{
    if(busy||inviteUncertain||data.loading||data.error||!data.data)return;
    const ok=await run('/invite',{phone,role},data.reload);
    if(ok===true){setPhone('');setPage(1);}
    else if(ok!=='invalid')setInviteUncertain(true);
  };
  const pages=data.data?Math.max(1,Math.ceil(data.data.total/data.data.pageSize)):null;
  const pageNote=useRef<HTMLSpanElement>(null),awaitFocus=useRef(false);
  function move(p:number){awaitFocus.current=true;setPage(p);}
  useLayoutEffect(()=>{
    if(awaitFocus.current&&data.data){
      awaitFocus.current=false;
      if(document.activeElement===document.body||pageNote.current?.parentElement?.contains(document.activeElement))pageNote.current?.focus();
    }
  },[data.data]);
  return <section className="card stack"><h2>Сотрудники платформы</h2>
    <form className="stack" onSubmit={e=>{e.preventDefault();void invite();}}>
      <label>Телефон существующего аккаунта<input type="tel" data-staff-draft-focus="" className="field" disabled={busy||inviteUncertain} value={phone} onChange={e=>setPhone(e.currentTarget.value)} required/></label>
      <label>Должность<select className="field" disabled={busy||inviteUncertain} value={role} onChange={e=>{const v=e.currentTarget.value;if(v==='accountant'||v==='analyst'||v==='advertiser')setRole(v);}}>
        <option value="accountant">Бухгалтер</option><option value="analyst">Аналитик</option><option value="advertiser">Рекламщик</option></select></label>
      <button className="btn" type="submit" disabled={busy||inviteUncertain||data.loading||!!data.error||!data.data||!phone.trim()}>Пригласить сотрудника</button>
      <p className="note">Несохранённые номер и роль сбрасываются при потере сети или изменении доступа. Перед новым приглашением проверьте список.</p>
      {inviteUncertain&&<div className="stack" role="alert"><p>Сверьте список назначений. Телефон получателя в списке недоступен. Повтор не выполняется автоматически.</p><button type="button" className="btn ghost" disabled={busy||data.loading||!!data.error||!data.data} onClick={()=>{setPhone('');setInviteUncertain(false);}}>Очистить черновик после сверки</button></div>}
    </form>
    {(page>1||(pages??0)>1)&&<nav className="row" aria-label="Страницы назначений платформы">
      <button type="button" className="btn ghost small" disabled={busy||page<=1} onClick={()=>move(page-1)}>Назад</button>
      <span ref={pageNote} tabIndex={-1} role="status">{pages===null?`Страница ${page}`:`Страница ${page} из ${pages} · всего ${data.data?.total}`}</span>
      <button type="button" className="btn ghost small" disabled={busy||pages===null||page>=pages||page>=1000} onClick={()=>move(page+1)}>Далее</button>
      {pages!==null&&page>pages&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>move(pages)}>К последней странице</button>}
    </nav>}
    {data.loading?<p role="status">Загружаем сотрудников…</p>:data.error?<StaffReadError error={data.error} reload={data.reload}/>:data.data&&<>
      {!data.data.items.length&&<p>{data.data.total?'На этой странице больше нет назначений.':'Нет назначений.'}</p>}
      {data.data.items.map(a=><div className="card stack" key={a.id}><b>{a.name} · {names[a.role]}</b>
        <span>{a.state==='active'?'Доступ действует':a.state==='expired'?'Приглашение истекло':'Ожидает принятия'}</span>
        {a.state==='invited'&&<span className="note">{staffInvitationDeadline(a.expiresAt)}</span>}
        <button className="btn ghost" disabled={busy} onClick={()=>{
          const text=a.state==='active'?'Прекратить рабочий доступ сотрудника?':'Убрать приглашение из списка?';
          if(confirm(text))void run('/'+a.id+'/end',{},data.reload);
        }}>{a.state==='active'?'Отозвать доступ':a.state==='expired'?'Убрать истёкшее приглашение':'Отменить приглашение'}</button>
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
  const report=useStaffRead(async()=>checkedReport(await get<unknown>(root+'/'+a.id+'/report/'+a.role),a.role),a.id+':'+a.role);
  const focus=useStaffReadFocus(report,a.id+':'+a.role);
  return <section className="card stack"><h2 tabIndex={-1} ref={focus.heading}>{names[a.role]} TrakSOS</h2>
    {report.loading?<p role="status">Загружаем рабочие данные…</p>:report.error?<StaffReadError error={report.error} reload={focus.reload} retryRef={focus.retry}/>:report.data&&<>
      {report.data.period&&<p className="note">Закрытый месяц UTC: {report.data.period.from} — {report.data.period.to} (не включая)</p>}
      {a.role==='accountant'?<><h3>Сводка существующих проводок</h3>
        {partialStaffAccounting(report.data.data)&&<div role="status" className="banner warn stack">Часть показателей отсутствует. Это неполный отчёт.<button className="btn ghost" onClick={focus.reload}>Повторить загрузку отчёта</button></div>}
        {report.data.data.entries==='0'?<p className="empty">За указанный месяц в реестре нет проводок.</p>:<>
        <div className="card"><small>Проводки</small><h2>{report.data.data.entries??'Недоступно'}</h2></div>
        <div className="card"><small>Сальдо проводок по счёту платформы</small><h2>{rub(report.data.data.platformNet)}</h2></div>
        <div className="card"><small>Платежи клиентов</small><h2>{rub(report.data.data.clientPayments)}</h2></div>
        <div className="card"><small>Возвраты клиентам</small><h2>{rub(report.data.data.refunds)}</h2></div>
        <h3>Движение по счёту платформы</h3>
        <div className="card"><small>Положительные проводки</small><h2>{rub(report.data.data.platformCredits)}</h2></div>
        <div className="card"><small>Отрицательные проводки (модуль суммы)</small><h2>{rub(report.data.data.platformDebits)}</h2></div>
        <div className="card"><small>Количество проводок платформы</small><h2>{report.data.data.platformEntries??'Недоступно'}</h2></div>
        <div className="card"><small>Платёжные проводки клиентов</small><h2>{report.data.data.clientPaymentEntries??'Недоступно'}</h2></div>
        <div className="card"><small>Проводки возврата клиентам</small><h2>{report.data.data.clientRefundEntries??'Недоступно'}</h2></div>
        </>}
        <p className="note">Источник: агрегаты существующего реестра проводок. Сверка с банковской выпиской и выгрузка отдельных проводок не входят в этот кабинет. Доступен только предыдущий закрытый месяц UTC.</p>
        <p className="note">Это проводки, не банковский остаток и не налоговый отчёт. Количество проводок не равно числу отдельных банковских операций. Платежи и изменение реквизитов недоступны.</p>
      </>:a.role==='analyst'?<><h3>Общая активность</h3>{report.data.data.orders==null?<p className="empty">Итог скрыт: выборка слишком мала для безопасного показа. Это не означает, что заявок не было.</p>:<div className="card"><small>Заявки за закрытый месяц</small><h2>{report.data.data.orders}</h2></div>}
        {report.data.data.orders!=null&&<><h3>Текущие результаты заявок этого периода</h3>
        {report.data.data.completedOrders==null||report.data.data.unfulfilledOrders==null||report.data.data.otherOrders==null
          ?<p className="note">Разбивка скрыта для защиты данных клиентов: одна или несколько групп слишком малы для показа.</p>
          :<div className="stack">
            <div className="card"><small>Завершены</small><h2>{report.data.data.completedOrders}</h2></div>
            <div className="card"><small>Отменены / исполнитель не найден</small><h2>{report.data.data.unfulfilledOrders}</h2></div>
            <div className="card"><small>Другие статусы</small><h2>{report.data.data.otherOrders}</h2></div>
          </div>}
        <p className="note">Статусы на момент отчёта, а не исторические статусы на конец месяца. Без персональных данных и детализации по клиентам.</p></>}
      </>:<><h3>Сводка по акциям комиссии</h3><p className="note">Текущий срез: статусы акций на момент загрузки, без отчётного периода.</p>{['activePromotions','scheduledPromotions','endedPromotions','disabledPromotions'].every(k=>report.data!.data[k]==='0')?<p className="empty">В реестре пока нет акций комиссии.</p>:<><div className="card"><small>Действующие акции комиссии</small><h2>{report.data.data.activePromotions??'Недоступно'}</h2></div>
        <div className="card"><small>Запланированные включённые акции</small><h2>{report.data.data.scheduledPromotions??'Недоступно'}</h2></div>
        <div className="card"><small>Завершившиеся включённые акции</small><h2>{report.data.data.endedPromotions??'Недоступно'}</h2></div>
        <div className="card"><small>Отключённые акции</small><h2>{report.data.data.disabledPromotions??'Недоступно'}</h2></div>
        </>}
        <p className="note">Рекламная атрибуция, расходы и конверсия не подключены. Эта сводка не показывает результаты рекламы.</p>
      </>}
    </>}
    {report.data&&<p className="note" role="status">{report.data.calculatedAt&&Number.isFinite(Date.parse(report.data.calculatedAt))?'Отчёт сформирован: '+new Date(report.data.calculatedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'Время формирования отчёта не передано сервером.'}</p>}
    <button type="button" className="btn ghost" aria-disabled={report.loading} onClick={focus.reload}>Обновить отчёт</button>
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить своё рабочее назначение? Для возвращения потребуется новое приглашение. Обычный выход в меню сохраняет назначение.'))leave();}}>Прекратить рабочее назначение</button>
  </section>;
}
