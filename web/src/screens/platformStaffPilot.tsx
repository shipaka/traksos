import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ApiError,get,post,getToken,onEvent} from '../api.ts';
import {StaffRefreshBoundary,StaffReadError,StaffOfflineNotice,StaffWorkspaceHeader,useStaffRead} from './staffCabinetRefresh.tsx';
import {uncertainStaffWrite,staffPeriod,staffCount,partialStaffAccounting} from './staffRecovery20261209.ts';
import {knownStaffInvitationRefusal,staffInvitationPhoneValid} from './qaInsuranceStaff20261210.ts';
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
type ManageDraft={phone:string;role:Role;uncertain:boolean;message:string};
const emptyManageDraft=():ManageDraft=>({phone:'',role:'accountant',uncertain:false,message:''});
type SessionResume={draft:ManageDraft;focus:string|null};
function Session({token}:{token:string}){
  const [epoch,setEpoch]=useState(0),[pulse,setPulse]=useState(0),[invalid,setInvalid]=useState(false),[hidden,setHidden]=useState(document.visibilityState==='hidden'||!navigator.onLine);
  const resume=useRef<SessionResume>({draft:emptyManageDraft(),focus:null});
  const captureFocus=()=>{
    const active=document.activeElement as HTMLElement|null;
    const target=active?.getAttribute('data-platform-focus');
    if(target)resume.current.focus=target;
  };
  useLayoutEffect(()=>{
    const reset=()=>{captureFocus();setEpoch(v=>v+1);},invalidate=()=>{resume.current={draft:emptyManageDraft(),focus:null};setInvalid(true);};
    const visibility=()=>{setHidden(document.visibilityState==='hidden'||!navigator.onLine);reset();};
    const off=onEvent(e=>{if(e.type==='platform_staff_cabinet')reset();});
    for(const e of authEvents)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',reset);window.addEventListener('online',visibility);window.addEventListener('offline',visibility);
    const timer=window.setInterval(()=>{captureFocus();setPulse(n=>n+1);},20000);
    return()=>{off();window.clearInterval(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',reset);window.removeEventListener('online',visibility);window.removeEventListener('offline',visibility);
      for(const e of authEvents)window.removeEventListener(e,invalidate);};
  },[]);
  if(invalid||getToken()!==token)return null;
  if(hidden)return !navigator.onLine&&document.visibilityState!=='hidden'?<StaffOfflineNotice title="Рабочее пространство TrakSOS"/>:null;
  return <StaffRefreshBoundary pulse={pulse}><Desk key={epoch} token={token} resume={resume.current}/></StaffRefreshBoundary>;
}
function Desk({token,resume}:{token:string;resume:SessionResume}){
  const access=useStaffRead(()=>get<Discovery>(root),'platform-staff',true);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{if(!access.loading&&(access.error||!access.data?.canManage)){resume.draft=emptyManageDraft();if(resume.focus?.startsWith('manage-'))resume.focus=null;}},[access.loading,access.error,access.data,resume]);
  const alive=useRef(true),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  const run=async(path:string,body:unknown,refresh:()=>Promise<void>)=>{
    if(lock.current||!alive.current||getToken()!==token||!navigator.onLine)return 'uncertain' as const;
    lock.current=true;setBusy(true);setError('');
    try{await post(root+path,body);if(alive.current&&getToken()===token)await refresh();return 'ok' as const;}
    catch(e){if(path==='/invite'&&e instanceof ApiError&&knownStaffInvitationRefusal(e.status,e.code)){if(alive.current&&getToken()===token)setError(e.message||'Приглашение отклонено. Проверьте номер и роль.');return 'rejected' as const;}if(alive.current&&getToken()===token){setError(uncertainStaffWrite);await refresh();}return 'uncertain' as const;}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <div className="tr-staff-workspace stack">
    <StaffWorkspaceHeader title="Рабочее пространство TrakSOS" reload={access.reload} checking={access.loading}/>
    {access.loading&&<p role="status">Проверяем доступ…</p>}
    {access.error?<StaffReadError error={access.error} reload={access.reload}/>:!access.data?.enabled?(!access.loading&&<p className="empty">Рабочее пространство недоступно.</p>):<div hidden={access.loading} style={access.loading?{display:'none'}:undefined}>
      {access.data.canManage&&<Manage run={run} busy={busy} resume={resume} accessChecking={access.loading}/>}
      {!show(access.data)&&<p className="empty">Нет действующих назначений.</p>}
      {access.data.assignments.map(a=>a.state==='invited'?<section className="card stack" key={a.id}>
        <h2>Приглашение: {names[a.role]}</h2><p>Действует до {new Date(a.expiresAt).toLocaleString('ru-RU')}</p>
        <button className="btn" disabled={busy} onClick={()=>void run('/'+a.id+'/accept',{},access.reload)}>Принять назначение</button>
      </section>:a.state==='active'?<Workspace key={a.id+':'+a.role} assignment={a} busy={busy} resume={resume} accessChecking={access.loading}
        leave={()=>void run('/'+a.id+'/end',{},access.reload)}/>:null)}
    </div>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
type Run=(path:string,body:unknown,refresh:()=>Promise<void>)=>Promise<'ok'|'rejected'|'uncertain'>;
function Manage({run,busy,resume,accessChecking}:{run:Run;busy:boolean;resume:SessionResume;accessChecking:boolean}){
  const [page,setPage]=useState(1),[view,setView]=useState<'current'|'expired'>('current');
  const data=useStaffRead(()=>get<{items:Assignment[];hasMore?:boolean}>(root+'/manage?'+new URLSearchParams({page:String(page),view})),'manage:'+view+':'+page);
  const [draft,setDraft]=useState(()=>resume.draft);
  const {phone,role,uncertain:inviteUncertain,message}=draft;
  const set=(change:Partial<ManageDraft>)=>{const next={...resume.draft,...change};resume.draft=next;setDraft(next);};
  const phoneRef=useRef<HTMLInputElement>(null),roleRef=useRef<HTMLSelectElement>(null);
  useEffect(()=>{
    if(accessChecking||data.loading||data.error||!data.data)return;
    const target=resume.focus;
    const el=target==='manage-phone'?phoneRef.current:target==='manage-role'?roleRef.current:null;
    if(el){el.focus({preventScroll:true});resume.focus=null;}
  },[accessChecking,data.loading,data.error,data.data,resume]);
  const invite=async()=>{
    if(busy||inviteUncertain||data.loading||data.error||!data.data)return;
    if(!staffInvitationPhoneValid(phone)){set({message:'Введите корректный телефон существующего аккаунта.'});phoneRef.current?.focus();return;}
    set({uncertain:true,message:'Отправляем приглашение; проверяем результат.'});
    const result=await run('/invite',{phone,role},data.reload);
    if(result==='ok')set({phone:'',message:'Приглашение отправлено.',uncertain:false});
    else if(result==='rejected'){set({message:'Приглашение отклонено. Проверьте номер и должность.',uncertain:false});phoneRef.current?.focus();}
    else set({uncertain:true,message:''});
  };
  return <section className="card stack"><h2>Сотрудники платформы</h2>
    <form className="stack" onSubmit={e=>{e.preventDefault();void invite();}}>
      <label>Телефон существующего аккаунта<input ref={phoneRef} data-platform-focus="manage-phone" type="tel" className="field" disabled={busy||inviteUncertain} value={phone} onChange={e=>set({phone:e.currentTarget.value,message:''})} required aria-describedby="platform-invite-help"/></label>
      <label>Должность<select ref={roleRef} data-platform-focus="manage-role" className="field" disabled={busy||inviteUncertain} value={role} onChange={e=>{const v=e.currentTarget.value;if(v==='accountant'||v==='analyst'||v==='advertiser')set({role:v,message:''});}}>
        <option value="accountant">Бухгалтер</option><option value="analyst">Аналитик</option><option value="advertiser">Рекламщик</option></select></label>
      <p className="note" id="platform-invite-help" role="status">{message||'Приглашение доступно только для существующего аккаунта.'}</p>
      <button className="btn" type="submit" disabled={busy||inviteUncertain||data.loading||!!data.error||!data.data||!phone.trim()}>Пригласить сотрудника</button>
      {inviteUncertain&&!busy&&<div className="stack" role="alert"><p>Сверьте список назначений. Телефон получателя в списке недоступен. Повтор не выполняется автоматически.</p><button type="button" className="btn ghost" disabled={busy||data.loading||!!data.error||!data.data} onClick={()=>set({phone:'',uncertain:false,message:''})}>Очистить черновик после сверки</button></div>}
    </form>
    <div className="row" role="group" aria-label="Список назначений">
      <button type="button" className="chip" aria-pressed={view==='current'} onClick={()=>{setView('current');setPage(1);}}>Текущие</button>
      <button type="button" className="chip" aria-pressed={view==='expired'} onClick={()=>{setView('expired');setPage(1);}}>Истёкшие приглашения</button>
    </div>
    {data.loading?<p role="status">Загружаем сотрудников…</p>:data.error?<StaffReadError error={data.error} reload={data.reload}/>:data.data&&<>
      {!data.data.items.length&&<p>{view==='current'?'Нет действующих назначений и приглашений.':'Нет истёкших приглашений на этой странице.'}</p>}
      {data.data.items.map(a=><div className="card stack" key={a.id}><b>{a.name} · {names[a.role]}</b>
        <span>{a.state==='active'?'Доступ действует':a.state==='expired'?'Приглашение истекло':'Ожидает принятия'}</span>
        <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm(a.state==='expired'?'Убрать истёкшее приглашение из списка?':'Прекратить рабочий доступ сотрудника?'))void run('/'+a.id+'/end',{},data.reload);}}>{a.state==='expired'?'Убрать приглашение':'Отозвать доступ'}</button>
      </div>)}
      <div className="row"><button type="button" className="btn ghost small" disabled={page===1} onClick={()=>setPage(p=>p-1)}>Назад</button><span>Страница {page}</span><button type="button" className="btn ghost small" disabled={!data.data.hasMore} onClick={()=>setPage(p=>p+1)}>Далее</button></div>
    </>}
  </section>;
}
function rub(v:string|null|undefined){
  if(!v||!/^[-]?[0-9]{1,30}$/.test(v))return 'Недоступно';
  const n=BigInt(v),a=n<0n?-n:n;
  return (n<0n?'−':'')+(a/100n).toLocaleString('ru-RU')+','+(a%100n).toString().padStart(2,'0')+' ₽';
}
function Workspace({assignment:a,leave,busy,resume,accessChecking}:{assignment:Assignment;leave:()=>void;busy:boolean;resume:SessionResume;accessChecking:boolean}){
  const report=useStaffRead(async()=>checkedReport(await get<unknown>(root+'/'+a.id+'/report/'+a.role),a.role),a.id+':'+a.role);
  const refreshButton=useRef<HTMLButtonElement>(null);
  const focusKey='report-'+a.id+':'+a.role;
  const [manual,setManual]=useState(false);
  useEffect(()=>{if(!accessChecking&&!report.loading&&(manual||resume.focus===focusKey)){refreshButton.current?.focus({preventScroll:true});if(resume.focus===focusKey)resume.focus=null;setManual(false);}},[accessChecking,report.loading,manual,resume,focusKey]);
  return <section className="card stack"><h2>{names[a.role]} TrakSOS</h2>
    {report.loading?<p role="status">Загружаем рабочие данные…</p>:report.error?<StaffReadError error={report.error} reload={report.reload}/>:report.data&&<>
      {report.data.period&&<p className="note">Закрытый месяц UTC: {report.data.period.from} — {report.data.period.to} (не включая)</p>}
      {a.role==='accountant'?<><h3>Сводка существующих проводок</h3>
        {partialStaffAccounting(report.data.data)&&<div role="status" className="banner warn stack">Часть показателей отсутствует. Это неполный отчёт.<button className="btn ghost" onClick={()=>void report.reload()}>Повторить загрузку отчёта</button></div>}
        {report.data.data.entries==='0'?<p className="empty">За указанный месяц в реестре нет проводок.</p>:<>
        <dl className="card"><dt>Проводки</dt><dd><strong>{report.data.data.entries??'Недоступно'}</strong></dd></dl>
        <dl className="card"><dt>Сальдо проводок по счёту платформы</dt><dd><strong>{rub(report.data.data.platformNet)}</strong></dd></dl>
        <dl className="card"><dt>Платежи клиентов</dt><dd><strong>{rub(report.data.data.clientPayments)}</strong></dd></dl>
        <dl className="card"><dt>Возвраты клиентам</dt><dd><strong>{rub(report.data.data.refunds)}</strong></dd></dl>
        <h3>Движение по счёту платформы</h3>
        <dl className="card"><dt>Положительные проводки</dt><dd><strong>{rub(report.data.data.platformCredits)}</strong></dd></dl>
        <dl className="card"><dt>Отрицательные проводки (модуль суммы)</dt><dd><strong>{rub(report.data.data.platformDebits)}</strong></dd></dl>
        <dl className="card"><dt>Количество проводок платформы</dt><dd><strong>{report.data.data.platformEntries??'Недоступно'}</strong></dd></dl>
        <dl className="card"><dt>Платёжные проводки клиентов</dt><dd><strong>{report.data.data.clientPaymentEntries??'Недоступно'}</strong></dd></dl>
        <dl className="card"><dt>Проводки возврата клиентам</dt><dd><strong>{report.data.data.clientRefundEntries??'Недоступно'}</strong></dd></dl>
        </>}
        <p className="note">Источник: агрегаты существующего реестра проводок. Сверка с банковской выпиской и выгрузка отдельных проводок не входят в этот кабинет. Доступен только предыдущий закрытый месяц UTC.</p>
        <p className="note">Это проводки, не банковский остаток и не налоговый отчёт. Количество проводок не равно числу отдельных банковских операций. Платежи и изменение реквизитов недоступны.</p>
      </>:a.role==='analyst'?<><h3>Общая активность</h3>{report.data.data.orders==null?<p className="empty">Итог скрыт: выборка слишком мала для безопасного показа. Это не означает, что заявок не было.</p>:<dl className="card"><dt>Заявки за закрытый месяц</dt><dd><strong>{report.data.data.orders}</strong></dd></dl>}
        {report.data.data.orders!=null&&<><h3>Текущие результаты заявок этого периода</h3>
        {report.data.data.completedOrders==null||report.data.data.unfulfilledOrders==null||report.data.data.otherOrders==null
          ?<p className="note">Разбивка скрыта для защиты данных клиентов: одна или несколько групп слишком малы для показа.</p>
          :<div className="stack">
            <dl className="card"><dt>Завершены</dt><dd><strong>{report.data.data.completedOrders}</strong></dd></dl>
            <dl className="card"><dt>Отменены / исполнитель не найден</dt><dd><strong>{report.data.data.unfulfilledOrders}</strong></dd></dl>
            <dl className="card"><dt>Другие статусы</dt><dd><strong>{report.data.data.otherOrders}</strong></dd></dl>
          </div>}
        <p className="note">Статусы на момент отчёта, а не исторические статусы на конец месяца. Без персональных данных и детализации по клиентам.</p></>}
      </>:<><h3>Сводка по акциям комиссии</h3><p className="note">Текущий срез: статусы акций на момент загрузки, без отчётного периода.</p>{['activePromotions','scheduledPromotions','endedPromotions','disabledPromotions'].every(k=>report.data!.data[k]==='0')?<p className="empty">В реестре пока нет акций комиссии.</p>:<><dl className="card"><dt>Действующие акции комиссии</dt><dd><strong>{report.data.data.activePromotions??'Недоступно'}</strong></dd></dl>
        <dl className="card"><dt>Запланированные включённые акции</dt><dd><strong>{report.data.data.scheduledPromotions??'Недоступно'}</strong></dd></dl>
        <dl className="card"><dt>Завершившиеся включённые акции</dt><dd><strong>{report.data.data.endedPromotions??'Недоступно'}</strong></dd></dl>
        <dl className="card"><dt>Отключённые акции</dt><dd><strong>{report.data.data.disabledPromotions??'Недоступно'}</strong></dd></dl>
        </>}
        <p className="note">Рекламная атрибуция, расходы и конверсия не подключены. Эта сводка не показывает результаты рекламы.</p>
      </>}
    </>}
    {report.data&&<p className="note" role="status">{report.data.calculatedAt&&Number.isFinite(Date.parse(report.data.calculatedAt))?'Отчёт сформирован: '+new Date(report.data.calculatedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'Время формирования отчёта не передано сервером.'}</p>}
    <button ref={refreshButton} data-platform-focus={focusKey} type="button" className="btn ghost" disabled={report.loading} onClick={()=>{setManual(true);resume.focus=focusKey;void report.reload();}}>Обновить отчёт</button>
    <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Прекратить своё рабочее назначение? Для возвращения потребуется новое приглашение. Обычный выход в меню сохраняет назначение.'))leave();}}>Прекратить рабочее назначение</button>
  </section>;
}
