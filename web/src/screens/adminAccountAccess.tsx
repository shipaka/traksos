import { useEffect, useRef, useState } from 'react';
import { post, get, fmtPhone, getSessionEpoch, ApiError } from '../api.ts';
import { useAction, useMe, useToast } from '../ui.tsx';
import {useDeveloperReportRead} from './useDeveloperReportRead20261209.ts';
import {exactReportNumber,reportMatches,reportStatus,reportDeliveryHint,reportMsk} from './adminReportPresentation20261209.ts';
import {readReportPending,makeReportPending,keepReportPending,clearReportPending,type ReportPending} from './adminDeveloperReportPending20261213.ts';
import { InsuranceAccessAdmin } from './insuranceAccessAdmin.tsx';

// Only non-staff accounts are manually provisioned here. Staff privileges
// remain controlled by the dedicated server-side phone allowlists.
const ROLE_OPTIONS = [
  { id: 'client', label: 'Клиент / владелец' },
  { id: 'driver', label: 'Водитель' },
  { id: 'master', label: 'Выездной мастер' },
  { id: 'tow', label: 'Эвакуаторщик' },
  { id: 'service', label: 'СТО и сервис' },
  { id: 'insurer', label: 'Страховой партнёр' },
  { id: 'inspection_operator', label: 'Оператор техосмотра' },
] as const;

const REPORT_TOPICS = [
  { value: 'registration', label: 'Ошибка регистрации' },
  { value: 'roles', label: 'Неправильные роли' },
  { value: 'login', label: 'Проблемы со входом' },
  { value: 'cabinet', label: 'Ошибка кабинета' },
  { value: 'other', label: 'Другая техническая проблема' },
] as const;
type ReportTopic = typeof REPORT_TOPICS[number]['value'];
type AccountResult = { user: { id: string; phone: string; name: string | null; roles: string[] }; activation: 'sms_reset' };
type InsurerInvite = {user: {id:string;phone:string}; temporaryPassword:string; expiresAt:string};
type DevReport = { id: string; user_id: string | null; phone: string | null; category: string;
  details: string; status: string; created_at: string; user_name: string | null;
  delivery_configured: boolean; delivery_sent_at: string | null; delivery_attempts: number;
  delivery_next_at: string; delivery_last_error: string | null };

export function AdminAccountAccess() {
  const {me}=useMe();
  const admin=!!me?.roles.includes('admin');
  const scope=(me?.id??'signed-out')+':admin-account-access';
  const scopeRef=useRef(scope);
  scopeRef.current=scope;
  const {busy,run}=useAction();
  const toast=useToast();
  const [reportQuery,setReportQuery]=useState('');
  const [requestedReport,setRequestedReport]=useState<string|null>(null);
  const [reportOffset,setReportOffset]=useState(0);
  const exact=exactReportNumber(reportQuery);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [roles, setRoles] = useState<string[]>(['client']);
  const [reason, setReason] = useState('');
  const [created, setCreated] = useState<AccountResult | null>(null);
  const [insurerInvite,setInsurerInvite]=useState<InsurerInvite|null>(null);
  const [reportPhone, setReportPhone] = useState('');
  const [category, setCategory] = useState<ReportTopic>('registration');
  const [details, setDetails] = useState('');
  const [lastReport, setLastReport] = useState<string | null>(null);
  const [pendingReport,setPendingReport]=useState<ReportPending|null>(null);
  const [reportBusy,setReportBusy]=useState(false);
  const [receiptAbsent,setReceiptAbsent]=useState(false);
  const reportOperation=useRef<symbol|null>(null);
  const [draftScope,setDraftScope]=useState('');
  const [error,setError]=useState('');
  const currentDraft=draftScope===scope;
  const exactLookup=currentDraft&&exact===requestedReport?requestedReport:null;
  const reports=useDeveloperReportRead<DevReport>(scope,admin&&currentDraft,exactLookup,currentDraft&&!exactLookup?reportOffset:0);
  const visibleReports=reports.data?.filter(report=>!!exactLookup||reportMatches(report.id,reportQuery))??[];
  function findReport(id:string|null){
    if(!id)return;
    setReportOffset(0);
    if(id===exactLookup)reports.reload();else setRequestedReport(id);
  }
  useEffect(()=>{
    setPhone('');setName('');setRoles(['client']);setReason('');setCreated(null);setInsurerInvite(null);
    setReportPhone('');setCategory('registration');setDetails('');setLastReport(null);setReportQuery('');setRequestedReport(null);setReportOffset(0);
    reportOperation.current=null;setReportBusy(false);setReceiptAbsent(false);
    setPendingReport(admin?readReportPending(scope):null);
    setError('');setDraftScope(scope);
  },[scope,admin]);

  async function createAccount() {
    if(!admin||busy||!currentDraft)return;
    if(roles.length<1||roles.length>3||reason.trim().length<10){
      setError('Для регистрации нужно от одной до трёх ролей и причина не короче 10 символов.');return;
    }
    if(!window.confirm('Создать новую учётную запись с указанными ролями? Пароль устанавливает сам владелец номера.'))return;
    const startedAs=scope;
    setError('');
    const result=await run(()=>post<AccountResult>('/api/admin/users/manual',{
      phone:phone.trim(),name:name.trim(),roles,reason:reason.trim(),
    }),null);
    if(scopeRef.current!==startedAs)return;
    if(result?.user?.id){
      setCreated(result);setReportPhone(result.user.phone);
      toast('Учётная запись создана. Передайте инструкцию для активации.');
    }else setError('Создание не подтверждено. Проверьте существующие аккаунты перед повтором, чтобы не создать дубль.');
  }

  async function createInsurerInvite() {
    if(!admin||busy||!currentDraft||reason.trim().length<10||roles.length!==1||roles[0]!=='insurer')return;
    if(!window.confirm('Подтверждаете личность страхового агента вне SMS? Создать одноразовый пароль на 24 часа для закреплённого номера? Если приглашение уже выдавалось, прежний временный пароль перестанет действовать.'))return;
    const startedAs=scope;
    setInsurerInvite(null);setError('');
    const result=await run(()=>post<InsurerInvite>('/api/admin/users/primary-insurer-invite',{
      phone:phone.trim(),name:name.trim(),reason:reason.trim()
    }),null);
    if(scopeRef.current!==startedAs)return;
    if(result?.temporaryPassword) {setInsurerInvite(result);setCreated(null);}
    else setError('Выдача не подтверждена. Проверьте номер, права и существующую учётную запись.');
  }

  function finishReport(attempt:ReportPending,id:string){
    clearReportPending(scope,attempt.requestId);
    setPendingReport(null);setReceiptAbsent(false);setLastReport(id);setDetails('');setError('');
    reports.reload();
    toast('Обращение сохранено. Если канал подключён, уведомление отправится автоматически.');
  }

  async function checkReceipt(){
    if(!admin||!currentDraft||busy||reportOperation.current||!pendingReport)return;
    const owner=scope,epoch=getSessionEpoch(),op=Symbol('report read');
    const active=()=>scopeRef.current===owner&&getSessionEpoch()===epoch&&reportOperation.current===op;
    reportOperation.current=op;setReportBusy(true);setReceiptAbsent(false);setError('');
    try{
      const answer=await get<{receipt:{id:string}|null}>('/api/admin/developer-reports/receipts/'+pendingReport.requestId);
      if(!active())return;
      const id=typeof answer?.receipt?.id==='string'?exactReportNumber(answer.receipt.id):null;
      if(id){finishReport(pendingReport,id);return;}
      if(answer?.receipt!==null)throw Error('Квитанция не подтверждена сервером.');
      setReceiptAbsent(true);
      setError('Квитанции пока нет. Это не доказывает, что запрос не сохранился. Можно повторить только то же обращение.');
    }catch{if(active())setError('Не удалось проверить квитанцию. Повторите только чтение.');}
    finally{if(reportOperation.current===op){reportOperation.current=null;setReportBusy(false);}}
  }

  function startDifferentReport(){
    if(!pendingReport||!receiptAbsent||reportOperation.current||!admin||!currentDraft)return;
    if(!window.confirm('Начать другое обращение? Предыдущее могло сохраниться. Не используйте эту кнопку для его повтора.'))return;
    clearReportPending(scope,pendingReport.requestId);
    setPendingReport(null);setReceiptAbsent(false);setReportPhone('');setCategory('registration');setDetails('');setError('');
  }

  async function fileReport() {
    if(!admin||busy||!currentDraft||reportOperation.current||details.trim().length<10)return;
    if(pendingReport&&!receiptAbsent)return;
    const owner=scope,epoch=getSessionEpoch(),op=Symbol('report write');
    const active=()=>scopeRef.current===owner&&getSessionEpoch()===epoch&&reportOperation.current===op;
    const intent={phone:reportPhone.trim()||undefined,category,details:details.trim()};
    reportOperation.current=op;setReportBusy(true);setError('');
    let attempted:ReportPending|null=null;
    try{
      const before=pendingReport??readReportPending(owner);
      if(before&&!pendingReport){if(active()){setPendingReport(before);setReceiptAbsent(false);}return;}
      const attempt=await makeReportPending(intent,before);
      if(!active())return;
      keepReportPending(owner,attempt);
      attempted=attempt;setPendingReport(attempt);setReceiptAbsent(false);
      const result=await post<{id:string}>('/api/admin/developer-reports',{...intent,requestId:attempt.requestId});
      if(!active())return;
      const id=typeof result?.id==='string'?exactReportNumber(result.id):null;
      if(id)finishReport(attempt,id);
      else setError('Сохранение не подтверждено. Проверьте квитанцию перед повтором.');
    }catch(cause){
      if(!active())return;
      if(attempted&&!pendingReport&&cause instanceof ApiError&&[400,422].includes(cause.status)){
        clearReportPending(owner,attempted.requestId);setPendingReport(null);setError(cause.message);
      }else if(!attempted)setError(cause instanceof Error?cause.message:'Не удалось подготовить безопасную отправку.');
      else setError('Сохранение не подтверждено. Проверьте квитанцию перед повтором.');
    }finally{if(reportOperation.current===op){reportOperation.current=null;setReportBusy(false);}}
  }

  async function copyReport(report: DevReport) {
    const message = [
      'TrakSOS — техническое обращение', 'Номер: ' + report.id,
      'Категория: ' + report.category,
      report.phone ? 'Телефон: ' + report.phone : '',
      'Описание: ' + report.details,
    ].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(message); toast('Скопировано. Передавайте только через закрытый канал.'); }
    catch { toast('Не удалось скопировать. Откройте обращение на этом экране.'); }
  }

  if(!admin)return <div className="card stack">
    <h3>Администрирование аккаунтов</h3>
    <p role="alert">Регистрация пользователей и технические обращения доступны только администратору.</p>
  </div>;
  return <div className="stack">
    {error&&<div className="banner warn" role="alert">{error}</div>}
    <div className="card stack">
      <div>
        <h3>Зарегистрировать человека вручную</h3>
        <span className="note">Для семьи, партнёров и обращений в поддержку. Аккаунт создаётся без пароля; человек подтвердит свой номер через SMS и сам установит пароль.</span>
      </div>
      <label className="stack"><span className="label">Номер телефона</span>
        <input className="field" type="tel" autoComplete="off" placeholder="+7 999 123-45-67" value={phone}
          onChange={e => { setPhone(e.target.value); setCreated(null); setInsurerInvite(null); }} />
      </label>
      <label className="stack"><span className="label">Имя (необязательно)</span>
        <input className="field" maxLength={120} placeholder="Имя пользователя" value={name}
          onChange={e => setName(e.target.value)} />
      </label>
      <div className="stack" role="group" aria-label="Назначаемые роли">
        <span className="label">Какие кабинеты получит пользователь?</span>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {ROLE_OPTIONS.map(option => <button type="button" key={option.id} className="chip"
            aria-pressed={roles.includes(option.id)}
            onClick={() => { setRoles(current => current.includes(option.id) ? current.filter(x => x !== option.id) : [...current, option.id]); setCreated(null); setInsurerInvite(null); }}>
            {option.label}
          </button>)}
        </div>
        <span className="note">Допустимо совмещать мастер + СТО, не более трёх ролей. Несовместимые роли будут отклонены сервером. Администратора и модератора здесь создать нельзя.</span>
        {roles.length>3&&<span className="note" role="alert">Выберите максимум три роли.</span>}
      </div>
      <label className="stack"><span className="label">Почему регистрируем вручную?</span>
        <textarea className="field" rows={2} maxLength={500}
          placeholder="Например: регистрация по обращению, помощь родственнику, сбой SMS"
          value={reason} onChange={e => setReason(e.target.value)} />
      </label>
      <button className="btn" type="button" disabled={busy||!currentDraft||roles.length<1||roles.length>3||reason.trim().length<10||phone.replace(/\D/g,'').length<10}
        onClick={createAccount}>Создать учётную запись</button>
      {roles.length===1&&roles[0]==='insurer'&&<div className="card stack">
        <b>Закреплённый страховой агент без SMS</b>
        <span className="note">Только для номера, заданного на VPS. Подтвердите личность вне SMS. При первом входе агент обязан создать собственный пароль; временный действует 24 часа. Действующий аккаунт не перезаписывается.</span>
        <button className="btn ghost" type="button" disabled={busy||!currentDraft||reason.trim().length<10||phone.replace(/\D/g,'').length<10} onClick={createInsurerInvite}>Создать страхового агента / перевыпустить приглашение</button>
        {insurerInvite&&currentDraft&&<div className="card stack" role="status">
          <span>Логин: {fmtPhone(insurerInvite.user.phone)}</span>
          <span>Временный пароль: <strong style={{overflowWrap:'anywhere'}}>{insurerInvite.temporaryPassword}</strong></span>
          <span className="note">Действует до {new Date(insurerInvite.expiresAt).toLocaleString('ru-RU')}. Передайте лично по защищённому каналу. Не сохраняйте в обращениях или журнале.</span>
          <button type="button" className="btn ghost small" onClick={()=>setInsurerInvite(null)}>Скрыть пароль</button>
        </div>}
      </div>}
      {created&&currentDraft&&<div className="card stack" role="status">
        <b>Создан аккаунт: {created.user.name ?? fmtPhone(created.user.phone)}</b>
        <span className="note">Роли: {created.user.roles.join(', ')}. Пользователь ещё не получил пароль и не вошёл.</span>
        <a className="btn ghost small" href={'#/admin/user/' + created.user.id}>Открыть карточку и управлять ролями</a>
        <span className="note">Для первого входа отправьте человеку адрес вашего сайта с разделом <strong>#/activate</strong>. Он вводит свой номер, получает SMS-код и создаёт собственный пароль.</span>
      </div>}
    </div>

    <InsuranceAccessAdmin />

    <div className="card stack">
      <h3>Передать проблему разработчику</h3>
      <span className="note">Можно оформить обращение по одному телефону, даже если пользователь ещё не зарегистрирован или вы не открывали его кабинет.</span>
      <label className="stack"><span className="label">Телефон (необязательно)</span>
        <input className="field" type="tel" value={reportPhone} placeholder="+7 ..."
          disabled={busy||reportBusy} onChange={e => {setReportPhone(e.target.value);setLastReport(null);}} />
      </label>
      <label className="stack"><span className="label">Тип проблемы</span>
        <select className="field" value={category} disabled={busy||reportBusy} onChange={e => {setCategory(e.target.value as ReportTopic);setLastReport(null);}}>
          {REPORT_TOPICS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label className="stack"><span className="label">Что не работает?</span>
        <textarea className="field" rows={4} maxLength={3000}
          placeholder="Опишите ошибку, когда появилась и чего ожидали. Пароли и SMS-коды сюда не писать."
          value={details} disabled={busy||reportBusy} onChange={e => {setDetails(e.target.value);setLastReport(null);}} />
      </label>
      <button className="btn" type="button" disabled={busy||reportBusy||!currentDraft||details.trim().length<10||(!!pendingReport&&!receiptAbsent)} onClick={fileReport}>
        {pendingReport?'Повторить исходное обращение':'Создать обращение разработчику'}
      </button>
      {pendingReport&&currentDraft&&<div className="card stack">
        <p className="note" role="status" style={{overflowWrap:'anywhere'}}>Номер операции: {pendingReport.requestId}. Квитанцию можно проверить без повторной отправки.</p>
        <button type="button" className="btn ghost small" disabled={busy||reportBusy} onClick={()=>void checkReceipt()}>Проверить квитанцию</button>
        {receiptAbsent&&<button type="button" className="btn ghost small" disabled={busy||reportBusy} onClick={startDifferentReport}>Начать другое обращение</button>}
      </div>}
      {lastReport&&currentDraft&&<div className="stack"><span className="note" role="status">Внутреннее обращение № {lastReport} сохранено в очереди.</span><button type="button" className="btn ghost small" onClick={()=>{setReportQuery(lastReport);findReport(exactReportNumber(lastReport));}}>Найти отправленное обращение</button></div>}
      <span className="note">Обращения надёжно сохраняются в админке. При наличии настроенного закрытого HTTPS-канала сервер сам передаёт разработчику только номер обращения и категорию — без телефона, паролей и описания проблемы. Без подключения канала пользуйтесь копированием в закрытый чат.</span>
    </div>

    <div className="card stack">
      <h3>Внутренние технические обращения</h3>
      {reports.readAt!==null&&<p className="note">Последнее успешное чтение: {reportMsk(new Date(reports.readAt).toISOString())}{reports.error?' · не удалось обновить, показан предыдущий снимок.':''}</p>}
      {reports.loading&&<p role="status" className="note">Проверяем очередь…</p>}
      {reports.error&&reports.data&&<p role="alert" className="note">Обновление не удалось. Повторите чтение; действия по старому снимку недоступны.</p>}
      <button type="button" className="btn ghost small" disabled={reports.loading} onClick={reports.reload}>{exactLookup?'Перепроверить точный номер':'Обновить очередь'}</button>
      <form className="stack" onSubmit={e=>{e.preventDefault();findReport(exact);}}>
        <label className="stack">Номер обращения<input className="field" value={reportQuery} maxLength={70} onChange={e=>{setReportQuery(e.target.value);setRequestedReport(null);}} placeholder="Номер из квитанции"/></label>
        <div className="row">
          <button type="submit" className="btn ghost small" disabled={!exact||reportQuery.length===0||reports.loading&&exact===exactLookup}>Найти по полному номеру</button>
          {(reportQuery||exactLookup)&&<button type="button" className="btn ghost small" onClick={()=>{setReportQuery('');setRequestedReport(null);setReportOffset(0);}}>Вернуться к очереди</button>}
        </div>
        <span className="note">Часть номера ищет на текущей странице. Полный номер проверяется во всей очереди.</span>
      </form>
      {reports.data&&!reports.loading&&!reports.error&&<p className="note" role="status">{exactLookup?
        (visibleReports.length?'Обращение найдено по точному номеру.':'Обращение с таким номером не найдено.'):
        'Страница '+(Math.floor(reportOffset/100)+1)+' · найдено: '+visibleReports.length+' из '+reports.data.length+' загруженных записей.'}</p>}
      {!exactLookup&&<div className="row"><button type="button" className="btn ghost small" disabled={!reportOffset||reports.loading} onClick={()=>setReportOffset(v=>Math.max(0,v-100))}>Предыдущая страница</button><button type="button" className="btn ghost small" disabled={reports.loading||!!reports.error||reports.data?.length!==100||reportOffset>=100000} onClick={()=>setReportOffset(v=>v+100)}>Следующая страница</button></div>}
      {!Array.isArray(reports.data)?<div className="card stack" role={reports.error?'alert':'status'}>
        <span>{reports.error?'Не удалось загрузить обращения: '+reports.error:
          reports.data?'Сервер вернул некорректный список обращений.':(exactLookup?'Проверяем точный номер…':'Загрузка обращений…')}</span>
        <button type="button" className="btn ghost small" onClick={reports.reload}>Повторить загрузку обращений</button>
      </div>
      :!exactLookup&&reports.data.length===0?<span className="note">{reports.loading||reports.error?'Результат не подтверждён':reportOffset?'На этой странице обращений нет':'Очередь пуста'}</span>
      :visibleReports.map(report=><div key={report.id} className="card stack">
        <div className="between">
          <b>{REPORT_TOPICS.find(x => x.value === report.category)?.label ?? report.category}</b>
          <span className={'pill ' + (report.status === 'resolved' ? 'good' : '')}>{reportStatus(report.status)}</span>
        </div>
        <span className="note" style={{overflowWrap:'anywhere'}}>№ {report.id}</span>
        <button type="button" className="btn ghost small" disabled={!!reports.error||reports.loading} onClick={async()=>{try{await navigator.clipboard.writeText(report.id);toast('Номер скопирован');}catch{toast('Не удалось скопировать номер');}}}>Скопировать номер</button>
        <span className="note">{reportMsk(report.created_at)}{report.phone ? ' · ' + fmtPhone(report.phone) : ''}</span>
        <span className="note" role="status">
          {report.delivery_sent_at ? 'Уведомление принято закрытым каналом'
            : !report.delivery_configured ? 'Канал не подключён — обращение хранится внутри TrakSOS'
            : report.status === 'resolved' ? 'Закрыто без внешнего уведомления'
            : report.delivery_attempts > 0 ? 'Повторная отправка запланирована'
            : 'Ожидает автоматической отправки'}
          {report.delivery_configured && !report.delivery_sent_at && report.delivery_attempts > 0
            ? ' · попыток: ' + report.delivery_attempts : ''}
          {reportDeliveryHint(report)}
        </span>
        <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{report.details}</span>
        <div className="row">
          <button type="button" className="btn ghost small" disabled={reports.loading||!!reports.error} onClick={() => copyReport(report)}>Скопировать для разработчика</button>
          {report.status !== 'resolved' && <button type="button" className="btn small" disabled={busy||reports.loading||!!reports.error}
            onClick={async()=>{
               if(!window.confirm('Проблема действительно устранена?'))return;
               const startedAs=scope;
               setError('');
               const result=await run(()=>post('/api/admin/developer-reports/'+report.id+'/resolve'),
                 'Обращение отмечено решённым');
               if(scopeRef.current!==startedAs)return;
               if(result)reports.reload();
               else setError('Закрытие не подтверждено. Сверьте обращение перед повтором.');
             }}>Отметить решённым</button>}
        </div>
      </div>)}
    </div>
  </div>;
}
