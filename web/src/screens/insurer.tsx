// Кабинет партнёра-страховщика: только назначенные администратором страховые заявки.
import { useEffect, useRef, useState } from 'react';
import { get, patch, fmtTime, onEvent } from '../api.ts';
import { useAction, useMe, useRoute } from '../ui.tsx';
import { insurancePresentation, insuranceQueueGroup } from '../insurancePresentation.ts';
import { decodeInsuranceQueuePage, insuranceQueuePath, queueCount, type InsuranceQueuePage, type QueueFilter } from '../insuranceQueuePage.ts';
import {useVehicleQueueSession,useVehicleQueuePage,VehicleQueueSearch,VehicleQueuePager} from './vehicleServiceQueueControls.tsx';

const labels: Record<string, string> = {
  sent_to_partner: 'Ждёт оформления', completed: 'Полис оформлен', rejected: 'Отказ',
};

type PartnerResource<T>={scope:string;data:T|null;error:string;loading:boolean};

/** Partner documents and finance must never survive an account/role switch.
 * A late HTTP response from the previous session is explicitly discarded.
 * Failed reads replace, rather than reuse, an older privileged result. */
function usePartnerResource<T>(path:string,scope:string,enabled=true,live=false,decode?:(value:unknown)=>T) {
  const [version,setVersion]=useState(0);
  const [state,setState]=useState<PartnerResource<T>>({
    scope:'',data:null,error:'',loading:true,
  });
  const serial=useRef(0);
  const scopeRef=useRef(scope);
  scopeRef.current=scope;
  const reload=()=>setVersion(n=>n+1);
  useEffect(()=>{
    const request=++serial.current;
    const currentScope=scope;
    setState({scope:currentScope,data:null,error:'',loading:enabled});
    if(!enabled)return ()=>{serial.current++;};
    get<T>(path).then(data=>{
      if(serial.current!==request||scopeRef.current!==currentScope)return;
      if(!decode && (data==null || (path==='/api/insurer/finance'
          ? !(Array.isArray((data as any).entries)&&Array.isArray((data as any).totals))
          : !Array.isArray(data))))
        throw new Error('Некорректный ответ от сервера');
      setState({scope:currentScope,data:decode?decode(data):data,error:'',loading:false});
    }).catch(e=>{
      if(serial.current!==request||scopeRef.current!==currentScope)return;
      setState({scope:currentScope,data:null,
        error:e instanceof Error?e.message:'Не удалось получить сведения',loading:false});
    });
    return ()=>{serial.current++;};
  },[path,scope,enabled,version]);
  useEffect(()=>{
    if(!live||!enabled)return;
    return onEvent(e=>{
      if(e.type==='vehicle_service'||e.type==='connection_restored')reload();
    });
  },[live,enabled,scope]);
  const current=state.scope===scope?state:null;
  return {data:enabled?current?.data??null:null,error:enabled?current?.error??'':'',
    loading:enabled?current?.loading??true:false,reload};
}

function futureDate(value:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const day=new Date(value+'T00:00:00Z');
  return Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===value
    &&value>new Date().toISOString().slice(0,10);
}
/** Chat entry always resolves to a real assigned insurance case, never a
 * generic or cross-partner inbox. The thread owns messages and permissions. */
export function InsurerChats() {
  const {me}=useMe();
  const epoch=useVehicleQueueSession();
  const scope=(me?.id??'signed-out')+':'+(me?.roles??[]).slice().sort().join(',')+':'+epoch;
  return <InsurerChatRegistry key={scope} scope={scope} allowed={!!me?.roles.includes('insurer')}/>;
}
function InsurerChatRegistry({scope,allowed}:{scope:string;allowed:boolean}){
  const [filter,setFilter]=useState<QueueFilter>('all');
  const [search,setSearch]=useState(''),[applied,setApplied]=useState('');
  const [page,setPage]=useState(1);
  const q=useVehicleQueuePage(insuranceQueuePath(filter,page,applied),scope,allowed,
    value=>decodeInsuranceQueuePage(value,filter,page));
  const chats=q.data?.items;
  const count=q.data?queueCount(q.data,filter):0;
  return <main className="and19-chats and19-workspace and20-insurer-chats">
    <h1>Чаты по страховым делам</h1>
    <p>Уточнения и документы хранятся внутри соответствующей заявки. Здесь можно найти и ранее завершённые дела.</p>
    {allowed&&<>
      <div className="row" role="group" aria-label="Фильтр страховых чатов">
        {([['all','Все'],['action','Требуют действий'],['active','В работе'],['closed','Закрытые']] as const).map(([key,label])=>
          <button type="button" className="chip" key={key} aria-pressed={filter===key}
            onClick={()=>{setFilter(key);setPage(1);}}>{label}</button>)}
      </div>
      <VehicleQueueSearch search={search} setSearch={setSearch}
        apply={()=>{setApplied(search.trim());setPage(1);}} clear={()=>{setSearch('');setApplied('');setPage(1);}} reload={q.reload}/>
    </>}
    {!chats&&<div className="and19-panel" role={q.error?'alert':'status'}>{q.error
      ? <>Не удалось открыть список дел: {q.error}
        <button type="button" className="btn ghost small" onClick={q.reload}>Повторить загрузку чатов</button></>
      : allowed?'Загружаем назначенные дела…':'Страховые дела доступны назначенному страховому партнёру.'}</div>}
    {q.data&&<><span className="label">Показано дел: {chats?.length??0} из {count}</span>
      {chats?.length===0&&<div className="and19-panel">{count?'На этой странице дел нет.':'По выбранным условиям дел нет.'}</div>}
      {chats?.map(r=><a className="and19-row-link" key={r.id} href={'#/insurance/request/'+encodeURIComponent(r.id)}>
        <span>{[r.brand,r.model].filter(Boolean).join(' ') || 'Страховое дело'}
          <small>{r.plate||'Без госномера'} · {insurancePresentation(r.insurance_stage,r.status,'partner').label}</small>
        </span><span>Чат ›</span>
      </a>)}
      <VehicleQueuePager page={page} count={count} setPage={setPage}/>
    </>}
  </main>;
}

export function InsurerCabinet({inspectionOnly=false}:{inspectionOnly?:boolean}={}) {
  const { me,mode } = useMe();
  const dualPartnerRole = !!me?.roles.includes('insurer') && !!me?.roles.includes('inspection_operator');
  const [workspace,setWorkspace]=useState<'insurance'|'inspection'|'finance'|'common'>(inspectionOnly?'inspection':'insurance');
  const route = useRoute();
  // "processing" is the list view, never an inspection ID. Individual IDs
  // must open their own server-scoped case detail on desktop and mobile.
  const inspectionId = inspectionOnly && route[0]==='inspections' && route[1]!=='processing' ? route[1] : undefined;
  const [checkedSteps,setCheckedSteps] = useState<Record<string,boolean>>({});
  const canInsure=!!me?.roles.includes('insurer');
  const canInspect=!!me?.roles.some(role=>role==='insurer'||role==='inspection_operator');
  const identity=me?.id??'signed-out';
  const accessScope=identity+':'+mode+':'+(inspectionOnly?'inspection':'insurance')+':'+(me?.roles??[]).slice().sort().join(',');
  const identityRef=useRef(accessScope);
  identityRef.current=accessScope;
  const finance=usePartnerResource<{entries:{id:string;kind:string;entry_type:string;amount_kopecks:string;note:string|null;created_at:string}[];totals:{kind:string;accrued:string;paid:string;balance:string}[]}>(
    '/api/insurer/finance',accessScope+':finance',canInspect,true);
  // PostgreSQL monetary counters are text integers in kopecks. Avoid losing
  // precision or printing "NaN ₽" for missing/malformed backend totals.
  const money=(value:string|number|bigint|undefined|null)=>{
    const literal=String(value??'');
    if(!/^-?\d+$/.test(literal))return '—';
    const cents=BigInt(literal),negative=cents<0n,abs=negative?-cents:cents;
    const rubles=new Intl.NumberFormat('ru-RU').format(abs/100n);
    return (negative?'−':'')+rubles+','+String(abs%100n).padStart(2,'0')+' ₽';
  };
  const inspections=usePartnerResource<any[]>('/api/insurer/inspections',
    accessScope+':inspections',canInspect,true);
  const { busy, run } = useAction();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [inspectionNotes,setInspectionNotes]=useState<Record<string,string>>({});
  const [inspectionView,setInspectionView]=useState<'active'|'history'>('active');
  const [expires, setExpires] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<QueueFilter>(
    route[1]==='requests' ? 'all' : 'action');
  const [search, setSearch] = useState('');
  const [appliedSearch,setAppliedSearch]=useState('');
  const [page,setPage]=useState(1);
  const queryPath=insuranceQueuePath(filter,page,appliedSearch);
  const requests=usePartnerResource<InsuranceQueuePage>(queryPath,accessScope+':'+queryPath,
    !inspectionOnly&&canInsure,true,value=>decodeInsuranceQueuePage(value,filter,page));
  const [actionError,setActionError]=useState('');
  const [draftScope,setDraftScope]=useState('');
  const currentDraft=draftScope===accessScope;
  useEffect(()=>{
    // This may be the same mounted component with a different login or a
    // switched insurer/inspection workspace. Reset all case-specific input.
    setDraftScope(accessScope);setCheckedSteps({});setNotes({});
    setInspectionNotes({});setExpires({});setActionError('');
    setSearch('');setAppliedSearch('');setPage(1);setInspectionView('active');
    setWorkspace(inspectionOnly?'inspection':'insurance');
    setFilter(route[1]==='requests'?'all':'action');
  },[accessScope]);
  async function update(id: string, status: 'completed' | 'rejected') {
    const startedAs=accessScope;
    const note = (currentDraft?(notes[id]??''):'').trim();
    const policyExpiresOn = currentDraft?expires[id]:undefined;
    if (status === 'rejected' && !note) {
      setActionError('Укажите причину отказа — клиент должен её видеть.');
      return;
    }
    if(status==='completed'&&!futureDate(policyExpiresOn??'')){
      setActionError('Укажите корректную будущую дату окончания полиса.');
      return;
    }
    if(inspectionOnly)return;
    setActionError('');
    const result = await run(() => patch(`/api/insurer/requests/${id}`, {
      status, note: note || undefined,
      policyExpiresOn: status === 'completed' ? policyExpiresOn : undefined,
    }), 'Заявка обновлена');
    if(identityRef.current!==startedAs)return;
    if(result){
      setNotes(old=>{const value={...old};delete value[id];return value;});
      setExpires(old=>{const value={...old};delete value[id];return value;});
      requests.reload();
    }else setActionError('Изменение заявки не подтверждено. Обновите очередь перед повторной отправкой.');
  }
  async function decideInspection(id:string,status:'completed'|'rejected') {
    const startedAs=accessScope;
    const note=(currentDraft?(inspectionNotes[id]??''):'').trim();
    if(status==='rejected'&&!note){setActionError('Укажите причину отказа.');return;}
    if(status==='completed'&&note.length<5){
      setActionError('Укажите фактический результат осмотра (не менее 5 символов).');return;
    }
    setActionError('');
    const result=await run(()=>patch('/api/insurer/inspections/'+id,{status,note:note||undefined}),
      status==='completed'?'Техосмотр отмечен выполненным':'Заявка отклонена');
    if(identityRef.current!==startedAs)return;
    if(result){
      setCheckedSteps(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!key.startsWith(id+':'))));
      setInspectionNotes(old=>{const values={...old};delete values[id];return values;});
      inspections.reload();
    }else setActionError('Решение по техосмотру не подтверждено. Обновите очередь перед повторной отправкой.');
  }
  const queue=requests.data;
  const rows=queue?.items;
  const selectedCount=queue?queueCount(queue,filter):0;
  const pages=Math.max(1,Math.ceil(selectedCount/30));
  const inspectionRows:any[]|null=Array.isArray(inspections.data)?inspections.data:null;
  const financeData=finance.data;
  const visible=rows??[];
  // Separate approved inspection detail: available only to the assigned operator.
  // The existing /api/insurer/inspections endpoint enforces tenant access.
  if(inspectionId) {
    const item = inspectionRows?.find(r=>String(r.id)===inspectionId);
    if(!inspectionRows) return <main className="cabinet-page and20-inspection-detail">
      <a href="#/inspections" className="and20-return">← К техосмотрам</a>
      <div className="card" role={inspections.error?'alert':'status'}>{inspections.error
        ? <>Не удалось загрузить техосмотр: {inspections.error}
          <button type="button" className="btn ghost small" onClick={inspections.reload}>Повторить загрузку</button></>
        : 'Загрузка назначенного техосмотра…'}</div>
    </main>;
    if(!item) return <main className="cabinet-page and20-inspection-detail">
      <a href="#/inspections" className="and20-return">← К техосмотрам</a>
      <div className="card">Техосмотр не найден среди назначенных вам заявок.</div>
    </main>;
    const canRecord = item.status==='sent_to_partner';
    const verified = currentDraft&&['documents','vehicle','result'].every(k=>checkedSteps[inspectionId+':'+k]===true);
    const note=(currentDraft?(inspectionNotes[inspectionId]??''):'').trim();
    return <main className="cabinet-page and20-inspection-detail">
      <a href="#/inspections" className="and20-return">← К техосмотрам</a>
      <section className="and20-role-header">
        <span className="and20-kicker">TRAKSOS · ТЕХОСМОТР</span>
        <h1>Техосмотр №{item.number||item.id}</h1>
        <span className="and20-state">{item.status==='completed'?'Завершён':
          item.status==='rejected'?'Отказ':'Назначен оператору'}</span>
      </section>
      <section className="card and20-inspection-vehicle">
        <strong>{[item.brand,item.model,item.year].filter(Boolean).join(' ') || 'Транспортное средство'}</strong>
        <span>{item.plate||'Госномер не указан'}</span>
        {item.vin&&<span>VIN: {item.vin}</span>}
        {item.customer_name&&<span>Клиент: {item.customer_name}</span>}
        {item.comment&&<p>{item.comment}</p>}
      </section>
      <div className="and20-inspection-stages" aria-label="Ход техосмотра">
        {['Получено','Назначено','Осмотр','Завершено'].map((step,index)=>
          <span key={step} className={item.status==='completed'?'passed':index===1?'current':''}>{step}</span>)}
      </div>
      {canRecord ? <section className="card and20-inspection-checks">
        <h2>Этапы работы</h2>
        <p className="note">Отметьте только реально выполненные действия. TrakSOS не выдаёт диагностическую карту.</p>
        {([
          ['documents','Проверка документов'],
          ['vehicle','Осмотр транспортного средства'],
          ['result','Результат проверки'],
        ] as const).map(([key,label])=><label key={key} className="and20-inspection-check">
          <input type="checkbox" checked={currentDraft&&checkedSteps[inspectionId+':'+key]===true}
            onChange={e=>setCheckedSteps(old=>({...old,[inspectionId+':'+key]:e.target.checked}))}/>
          <span>{label}</span>
        </label>)}
        <label className="and20-inspection-note">Комментарий / результат осмотра
          <textarea className="field" maxLength={2000} value={currentDraft?(inspectionNotes[inspectionId]||''):''}
            placeholder="Фактические результаты проверки"
            onChange={e=>setInspectionNotes(old=>({...old,[inspectionId]:e.target.value}))}/>
        </label>
        {actionError&&<div className="banner warn" role="alert">{actionError}</div>}
        <button type="button" className="btn" disabled={busy||!verified||note.length<5}
          onClick={()=>decideInspection(inspectionId,'completed')}>Внести результат техосмотра</button>
        <button type="button" className="btn ghost" disabled={busy||note.length<5}
          onClick={()=>decideInspection(inspectionId,'rejected')}>Отказать с указанием причины</button>
        <p className="note">Завершение заявки в TrakSOS не означает выдачу диагностической карты. Её оформляют отдельно в уполномоченной системе.</p>
      </section> : <section className="card">
        <strong>{item.status==='completed'?'Заявка завершена':'Осмотр не активен'}</strong>
        {item.staff_note&&<p>{item.staff_note}</p>}
      </section>}
    </main>;
  }
  const insurerPriority = (rows??[]).find(r=>insuranceQueueGroup(r.insurance_stage,r.status)==='action')
    ??(rows??[]).find(r=>insuranceQueueGroup(r.insurance_stage,r.status)==='active');
  return (
    <main className="cabinet-page">
      <header className="cabinet-heading">
        <span className="label">TRAKSOS · Партнёрский кабинет</span>
        <h1>{workspace==='insurance'?'Страхование':workspace==='inspection'?'Техосмотры':workspace==='finance'?'Финансы':'Общие настройки'}</h1>
      </header>
      <nav className="partner-workspaces" aria-label="Разделы кабинета партнёра">
        {([['insurance','Страховки'],['inspection','Техосмотры'],['finance','Финансы'],['common','Общее']] as const)
          .filter(([key])=>(!inspectionOnly||key!=='insurance') && !(dualPartnerRole && (key==='insurance'||key==='inspection')))
          .map(([key,label])=><button type="button" key={key} className={'btn ghost'+(workspace===key?' active':'')}
            aria-pressed={workspace===key} onClick={()=>setWorkspace(key)}>{label}</button>)}
      </nav>
      {workspace==='insurance'&&!inspectionOnly&&<section className="and20-insurer-overview"
        aria-label="Оперативный страховой кабинет">
        <div className="and20-role-header">
          <span className="and20-kicker">TRAKSOS · СТРАХОВОЙ ПАРТНЁР</span>
          <h2>Рабочий стол</h2>
        </div>
        <div className="and20-partner-stats">
          {([
            ['Новые',queue?.newRequests],
            ['В расчёте',queue?queue.stages.preparing??0:undefined],
            ['Отправлены',queue?queue.stages.offers_sent??0:undefined],
            ['Оформлены',queue?.issued],
          ] as [string,number|undefined][]).map(([label,value])=><div key={label} className="and20-partner-stat">
            <small>{label}</small><strong>{value??'—'}</strong>
          </div>)}
        </div>
        {insurerPriority&&<a className="and20-insurer-focus" href={'#/insurance/request/'+encodeURIComponent(insurerPriority.id)}>
          <span className="and20-card-heading">Заявка · {insurerPriority.brand||'Грузовой автомобиль'} {insurerPriority.model||''}</span>
          <span className="and20-state">{insurancePresentation(insurerPriority.insurance_stage,insurerPriority.status,'partner').label}</span>
          <span className="and20-small-text">{insurancePresentation(insurerPriority.insurance_stage,insurerPriority.status,'partner').next}</span>
          <b>Открыть страховое дело ›</b>
        </a>}
      </section>}
      {workspace==='inspection'&&<section className="stack">
        <p className="sub">Здесь отображаются исключительно назначенные вам заявки на техосмотр. Страховые полисы и предложения в этом разделе не показываются.</p>
        <div className="cabinet-metrics">
          <div className="card tile"><span className="label">Заявок на техосмотр</span><b className="tile-value">{inspectionRows?.length??'—'}</b></div>
          <div className="card tile"><span className="label">В работе</span><b className="tile-value">{inspectionRows?.filter(r=>!['completed','rejected','cancelled'].includes(r.status)).length??'—'}</b></div>
          <div className="card tile"><span className="label">История</span><b className="tile-value">{inspectionRows?.filter(r=>['completed','rejected','cancelled'].includes(r.status)).length??'—'}</b></div>
        </div>
        <div className="row" role="group" aria-label="Показ техосмотров">
          <button type="button" className="chip" aria-pressed={inspectionView==='active'} onClick={()=>setInspectionView('active')}>В работе</button>
          <button type="button" className="chip" aria-pressed={inspectionView==='history'} onClick={()=>setInspectionView('history')}>История техосмотров</button>
          <button type="button" className="btn ghost small" onClick={inspections.reload}>Обновить</button>
        </div>
        {actionError&&<div className="banner warn" role="alert">{actionError}</div>}
        {!inspectionRows?<div className="empty" role={inspections.error?'alert':'status'}>{inspections.error?
            <>Не удалось загрузить техосмотры: {inspections.error}
              <button type="button" className="btn ghost small" onClick={inspections.reload}>Повторить загрузку техосмотров</button></>
            :'Загружаем техосмотры…'}</div>:
          inspectionRows.length===0?<div className="card stack"><h2>Техосмотров пока нет</h2><p>Здесь появятся назначенные заявки и история. Оформление диагностической карты будет добавлено отдельно.</p><button type="button" className="btn ghost" onClick={inspections.reload}>Обновить</button></div>:
          inspectionRows.filter(r=>inspectionView==='history' ? ['completed','rejected','cancelled'].includes(r.status) : !['completed','rejected','cancelled'].includes(r.status)).length===0 ?
          <div className="empty">{inspectionView==='history'?'История техосмотров пока пуста':'Активных техосмотров сейчас нет'}</div> :
          inspectionRows.filter(r=>inspectionView==='history' ? ['completed','rejected','cancelled'].includes(r.status) : !['completed','rejected','cancelled'].includes(r.status)).map(r=><article className="card stack" key={r.id}>
            <b>{r.brand} {r.model}</b><span>{r.plate||'Номер не указан'} · {fmtTime(r.created_at)}</span>
            {inspectionOnly&&<a className="btn" href={'#/inspections/'+encodeURIComponent(r.id)}>Открыть техосмотр и этапы →</a>}
            <span className="pill">{r.status==='completed'?'Завершён':r.status==='rejected'?'Отклонён':'В обработке'}</span>
            {r.comment&&<p>{r.comment}</p>}{r.staff_note&&<p className="note">{r.staff_note}</p>}
            {r.status==='sent_to_partner'&&<>
              <label className="stack"><span className="label">Комментарий или причина отказа</span>
                <textarea className="field" maxLength={2000} value={currentDraft?(inspectionNotes[r.id]??''):''}
                  onChange={e=>setInspectionNotes(v=>({...v,[r.id]:e.target.value}))}/></label>
              <div className="row">
                {!inspectionOnly&&<a className="btn small" href={'#/inspections/'+encodeURIComponent(r.id)}>Открыть этапы осмотра</a>}
                <button type="button" className="btn ghost small" disabled={busy||!currentDraft}
                  onClick={()=>decideInspection(r.id,'rejected')}>Отказать</button>
              </div>
              <p className="note">Отметка выполнения не является выдачей диагностической карты.</p>
            </>}
          </article>)}
        <p className="note">Назначение выполняет администратор. Выполнение заявки фиксируется отдельно от выдачи диагностической карты.</p>
      </section>}
      {workspace==='finance'&&<section className="stack">
        <p className="sub">Подтверждённые финансовые проводки по двум направлениям. Заявки без начислений не считаются доходом.</p>
        {!financeData?<div className="empty" role={finance.error?'alert':'status'}>{finance.error
          ? <>Не удалось загрузить финансы: {finance.error}
            <button type="button" className="btn ghost small" onClick={finance.reload}>Повторить загрузку финансов</button></>
          : 'Загружаем финансовый реестр…'}</div>:<>
          <div className="cabinet-metrics">
            {(['insurance','inspection'] as const).map(kind=>{
              const total=financeData.totals.find(t=>t.kind===kind);
              return <div className="card tile" key={kind}>
                <span className="label">{kind==='insurance'?'Страхование':'Техосмотры'}</span>
                <b className="tile-value">{money(total?.balance)}</b>
                <small>Начислено: {money(total?.accrued)} · Выплачено: {money(total?.paid)}</small>
              </div>;
            })}
            <div className="card tile"><span className="label">Общий остаток</span>
              <b className="tile-value">{financeData.totals.every(t=>/^-?\d+$/.test(String(t.balance)))?
                  money(financeData.totals.reduce((sum,t)=>sum+BigInt(t.balance),0n)):'—'}</b>
              <small>По всем подтверждённым проводкам</small>
            </div>
          </div>
          <h2>История операций</h2>
          {financeData.entries.length===0?<div className="empty">Подтверждённых операций пока нет.</div>:
            financeData.entries.map(entry=><article className="card between" key={entry.id}>
              <div className="stack"><b>{entry.kind==='insurance'?'Страхование':'Техосмотр'} · {entry.entry_type==='accrual'?'Начисление':entry.entry_type==='payout'?'Выплата':'Корректировка'}</b>
                <small>{fmtTime(entry.created_at)}</small>{entry.note&&<small>{entry.note}</small>}</div>
              <b>{entry.entry_type==='accrual'?'+':'−'}{money(entry.amount_kopecks)}</b>
            </article>)}
        </>}
      </section>}
      {workspace==='common'&&<section className="card stack">
        <h2>Общие разделы партнёра</h2>
        <a className="linkrow" href="#/profile">Профиль и настройки</a>
        <a className="linkrow" href="#/help">Помощь и инструкции</a>
        <a className="linkrow" href="#/offer/privacy">Обработка персональных данных</a>
      </section>}
      {workspace==='insurance'&&!inspectionOnly&&<>
      <div className="sub">Только страховые заявки, переданные вам TrakSOS. Остальные автомобили и сведения о клиентах недоступны.</div>
          <div className="web-case-toolbar">
            <div className="row" role="group" aria-label="Фильтр страховых заявок">
              {([['action', 'Требуют действий'], ['active', 'В работе'], ['all', 'Все'], ['closed', 'Закрытые']] as const).map(([key, title]) => (
                <button key={key} type="button" className="chip" aria-pressed={filter === key} onClick={() => {setFilter(key);setPage(1);}}>{title}</button>
              ))}
            </div>
            <form className="stack" onSubmit={e=>{e.preventDefault();setAppliedSearch(search.trim());setPage(1);}}>
              <label className="stack"><span className="label">Найти автомобиль</span>
                <input className="field" type="search" maxLength={100} placeholder="Марка, модель или госномер"
                  value={search} onChange={e=>setSearch(e.target.value)} /></label>
              <div className="row"><button className="btn small" type="submit">Найти</button>
                <button className="btn ghost small" type="button" onClick={()=>{setSearch('');setAppliedSearch('');setPage(1);}}>Сбросить</button>
                <button className="btn ghost small" type="button" onClick={requests.reload}>Обновить</button></div>
            </form>
          </div>
      {!queue ? <div className="empty" role={requests.error?'alert':'status'}>{requests.error
        ? <>Не удалось загрузить страховые дела: {requests.error}
          <button type="button" className="btn ghost small" onClick={requests.reload}>
            Повторить загрузку заявок
          </button></>
        : 'Загружаем заявки…'}</div>
        : queue.active+queue.history===0&&!appliedSearch ? <InsurerEmptyState onRefresh={requests.reload} />
        : <div className="stack">
          <div className="cabinet-metrics insurer-insurance-metrics">
            <div className="card tile"><span className="label">Всего назначено</span><b className="tile-value">{queue.active+queue.history}</b></div>
            <div className="card tile"><span className="label">Требуют действий</span><b className="tile-value">{queue.action}</b></div>
            <div className="card tile"><span className="label">В работе</span><b className="tile-value">{queue.working}</b></div>
            <div className="card tile"><span className="label">Закрыто</span><b className="tile-value">{queue.history}</b></div>
          </div>
          {actionError&&<div className="banner warn" role="alert">{actionError}</div>}
          {appliedSearch&&<p className="note">Сводка и список по запросу «{appliedSearch}».</p>}
          <span className="label">Показано заявок: {visible.length} из {selectedCount}</span>
          <div className="row" role="group" aria-label="Страницы страхового реестра">
            <button type="button" className="btn ghost small" disabled={page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}>Предыдущая</button>
            <span>Страница {page} из {pages}</span>
            <button type="button" className="btn ghost small" disabled={page>=pages} onClick={()=>setPage(p=>p+1)}>Следующая</button>
            {page>pages&&<button type="button" className="btn ghost small" onClick={()=>setPage(1)}>К первой странице</button>}
          </div>
          {!visible.length && <div className="empty">{filter==='action'?'Нет заявок, требующих действий. Новые обращения появятся здесь.':filter==='active'?'Нет заявок в работе.':'По выбранным фильтрам заявок нет.'}</div>}
          <div className="web-insurance-grid">
          {visible.map((r) => {
            const state=insurancePresentation(r.insurance_stage,r.status,'partner');
            return <details key={r.id} className={'card insurer-case-card tone-'+state.tone}>
              <summary className="insurer-case-summary">
                <span className="insurer-case-summary-main">
                  <span className="insurance-step-title">СТРАХОВОЕ ДЕЛО · {r.plate || 'БЕЗ НОМЕРА'}</span>
                  <strong>{r.brand} {r.model ?? ''}</strong>
                  <span className="insurer-case-next">{state.next}</span>
                  <small>Поступила {fmtTime(r.created_at)} · нажмите для подробностей</small>
                </span>
                <span className={'insurer-case-state tone-'+state.tone}>
                  <span className="insurer-case-state-dot" aria-hidden="true">●</span><span>{state.label}</span>
                </span>
              </summary>
              <div className="stack">
                <span className="note">{r.plate || 'Без номера'} · Подана {fmtTime(r.created_at)}</span>
                {r.comment && <span className="note">Комментарий клиента: {r.comment}</span>}
                {r.insurance_stage && <div className="insurance-agent-preview">
                  <b>Следующий шаг: {state.next}</b>
                  <p className="note">{state.detail} ФИО, сведения о грузовике, предложения и переписка открываются в рабочем деле.</p>
                  <a className="btn" href={`#/insurance/request/${r.id}`}>Открыть страховую заявку и чат →</a>
                </div>}
                {r.staff_note && <span className="note">Последний ответ: {r.staff_note}</span>}
                {r.policy_expires_on && <span className="note">Срок полиса: {String(r.policy_expires_on).slice(0, 10)}</span>}
                {r.status === 'sent_to_partner' && !r.insurance_stage && <>
                  <label className="stack">
                    <span className="label">Действует до</span>
                    <input className="field" type="date" value={currentDraft?(expires[r.id]??''):''}
                       min={new Date(Date.now()+86400000).toISOString().slice(0,10)}
                      onChange={(e) => setExpires((old) => ({ ...old, [r.id]: e.target.value }))} />
                  </label>
                  <textarea className="field" aria-label="Комментарий страховщика" maxLength={2000}
                    placeholder="Комментарий или причина отказа"
                    value={currentDraft?(notes[r.id]??''):''} onChange={(e) => setNotes((old) => ({ ...old, [r.id]: e.target.value }))} />
                  <div className="grid2">
                    <button type="button" className="btn small" disabled={busy||!currentDraft||!futureDate(expires[r.id]??'')} onClick={() => update(r.id, 'completed')}>Полис оформлен</button>
                    <button type="button" className="btn ghost small" disabled={busy} onClick={() => update(r.id, 'rejected')}>Отказать</button>
                  </div>
                </>}
              </div>
            </details>;
          })}
          </div>
        </div>}
      </>}

    </main>
  );
}


function InsurerEmptyState({onRefresh}:{onRefresh:()=>void}){
  const stages=[
    ['◇','Получение обращения','Клиент выбирает страхового агента и передаёт сведения о грузовике.'],
    ['▤','Подготовка расчётов','Вы проверяете документы и вручную готовите до 20 предложений.'],
    ['◈','Выбор клиентом','Клиент сравнивает стоимость и подтверждает нужный вариант.'],
    ['✓','Выдача полиса','Вы оформляете документ у страховщика и прикрепляете PDF в переписке.'],
  ];
  return <div className="insurer-empty-workspace stack">
    <div className="insurer-overview">
      <div className="insurer-stat"><span>Назначено</span><strong>0</strong><small>Пока нет заявок</small></div>
      <div className="insurer-stat"><span>Входящие</span><strong>0</strong><small>Ожидают приёма</small></div>
      <div className="insurer-stat"><span>На оформлении</span><strong>0</strong><small>Дела в работе</small></div>
      <div className="insurer-stat"><span>Завершены</span><strong>0</strong><small>Переданные полисы</small></div>
    </div>
    <section className="card insurer-empty-intro">
      <div className="insurer-empty-symbol" aria-hidden="true">◇</div>
      <div className="stack"><span className="insurance-step-title">РАБОЧАЯ ОЧЕРЕДЬ</span>
        <h2>Назначенных заявок пока нет</h2>
        <p>Когда клиент выберет вас страховым партнёром, здесь появится его обращение, анкета автомобиля и переписка.
        Заявки от других агентств недоступны.</p>
        <div className="row"><button className="btn small" type="button" onClick={onRefresh}>↻ Проверить новые заявки</button>
          <a className="btn ghost small" href="#/profile">Профиль партнёра</a></div>
      </div>
    </section>
    <section className="card insurer-workflow-guide">
      <div><span className="insurance-step-title">РАБОЧИЙ ПРОЦЕСС</span><h2>Как обрабатывается страхование</h2>
        <p className="note">Оформление у страховой компании проходит вручную, без API-интеграции.</p></div>
      <div className="insurer-workflow-steps">{stages.map(([symbol,title,description],i)=>
        <div className="insurer-workflow-step" key={title}>
          <span className="insurer-workflow-icon" aria-hidden="true">{symbol}</span>
          <small>Этап {i+1}</small><b>{title}</b><p>{description}</p>
        </div>)}
      </div>
    </section>
  </div>;
}
