import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, post, patch, fmtTime, onEvent } from '../api.ts';
import { useMe } from '../ui.tsx';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import { insurancePresentation } from '../insurancePresentation.ts';

const validFutureDate=(value:string):boolean=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value
    &&value>new Date().toISOString().slice(0,10);
};

/** Оформление заявки для владельца или водителя с разрешением владельца. */
export function VehicleServiceApplication(props: { vehicleId: string; onCreated: () => void }) {
  const {me}=useMe();
  return <ScopedVehicleServiceApplication key={JSON.stringify([me?.id??null,props.vehicleId])} {...props}/>;
}
function ScopedVehicleServiceApplication({vehicleId,onCreated}:{vehicleId:string;onCreated:()=>void}){
  const [busy,setBusy]=useState(false);
  const [kind, setKind] = useState<'insurance' | 'inspection'>('insurance');
  const [comment, setComment] = useState('');
  const [open, setOpen] = useState(false);
  const [message,setMessage]=useState('');
  const [uncertain,setUncertain]=useState(false);
  const [duplicate,setDuplicate]=useState(false);
  const [sessionEnded,setSessionEnded]=useState(false);
  const active=useRef(false),pending=useRef(false);
  useLayoutEffect(()=>{
    active.current=true;
    const invalidate=()=>{
      active.current=false;setOpen(false);setComment('');setMessage('');setBusy(false);setDuplicate(false);setSessionEnded(true);
    };
    window.addEventListener('traksos-auth-session-change',invalidate);
    return ()=>{active.current=false;window.removeEventListener('traksos-auth-session-change',invalidate);};
  },[]);
  if(sessionEnded)return <p role="status">Сессия изменилась. Откройте карточку машины снова.</p>;
  return (
    <div className="stack">
      <button type="button" className="btn ghost small" disabled={busy} onClick={() => setOpen(!open)}>
        {open ? 'Скрыть оформление' : 'Страхование / техосмотр'}
      </button>
      {open && <form className="stack" onSubmit={async (e) => {
        e.preventDefault();
        if(kind!=='inspection'||!active.current||pending.current||uncertain||duplicate)return;
        pending.current=true;setBusy(true);setMessage('');
        let confirmed=false;
        try{
          await post('/api/vehicle-service-requests',{vehicleId,kind,comment:comment||undefined});
          confirmed=true;
        }catch(error){
          if(active.current){
            const rejected=error as {status?:number;code?:string};
            if(rejected?.status===400&&rejected.code==='duplicate_request'){
              setDuplicate(true);setOpen(false);
              setMessage('По этой машине уже есть активный техосмотр. Откройте существующую заявку в истории.');
              onCreated();
            }else{
              setUncertain(true);setMessage('Отправка не подтверждена. Проверьте историю заявок перед повтором.');
            }
          }
        }finally{
          pending.current=false;if(active.current)setBusy(false);
        }
        if(confirmed&&active.current){
          setOpen(false);setComment('');setMessage('Заявка отправлена');onCreated();
        }
      }}>
        <select className="field" aria-label="Услуга" disabled={busy} value={kind} onChange={(e) => setKind(e.target.value as 'insurance' | 'inspection')}>
          <option value="insurance">Страхование</option>
          <option value="inspection">Техосмотр</option>
        </select>
        {kind === 'insurance' && <>
          <div className="banner">
            Страхование оформляется с выбранным агентом: ФИО, полные данные грузовика,
            предложения от 1 до 20 страховых компаний и готовый PDF в одной переписке.
          </div>
          <a className="btn" href={`#/insurance/request/new/${vehicleId}`}>Выбрать агента и заполнить анкету →</a>
        </>}
        {kind === 'inspection' && <>
        <textarea className="field" aria-label="Комментарий к заявке" placeholder="Комментарий (необязательно)" disabled={busy} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} />
        <span className="note">Заявка передаётся на обработку. Оформление полиса или техосмотра выполняет уполномоченный партнёр.</span>
        <button className="btn small" disabled={busy||uncertain||duplicate}>Отправить заявку</button>
        {uncertain&&<button type="button" className="btn ghost small" onClick={()=>{setUncertain(false);setMessage('');}}>Я проверил историю, разрешить повтор</button>}
        </>}
      </form>}
      {message&&<p role={uncertain?'alert':'status'}>{message}</p>}
      {duplicate&&<button type="button" className="btn ghost small" onClick={()=>{
        window.dispatchEvent(new CustomEvent('traksos:open-vehicle-service-history',{detail:{vehicleId}}));
        setDuplicate(false);setMessage('');
      }}>Открыть историю техосмотров этой машины</button>}
    </div>
  );
}

/** История страхования и техосмотра доступна прямо в карточке машины. */
export function VehicleServiceHistory(props: { id: string; isDriver: boolean; refreshVersion: number; hideActivePreview?:boolean; garageChecking?:boolean }) {
  const {me}=useMe();
  return <ScopedVehicleServiceHistory key={JSON.stringify([me?.id??null,props.id,props.isDriver])} {...props}/>;
}
function ScopedVehicleServiceHistory({id,isDriver,refreshVersion,hideActivePreview=false,garageChecking=false}:{id:string;isDriver:boolean;refreshVersion:number;hideActivePreview?:boolean;garageChecking?:boolean}){
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const identity=(me?.id??'')+':'+id;
  const identityRef=useRef(identity);
  identityRef.current=identity;
  const serialRef=useRef(0);
  const alive=useRef(false),ended=useRef(false),pending=useRef(false),trailing=useRef(false);
  const [sessionEnded,setSessionEnded]=useState(false);
  const [reloadVersion,setReloadVersion]=useState(0);
  const [history,setHistory]=useState<{
    identity:string;items:any[]|null;error:string;loading:boolean;
  }>({identity:'',items:null,error:'',loading:true});
  const [renewing,setRenewing]=useState<string|null>(null);
  const [expiry,setExpiry]=useState('');
  const [savingError,setSavingError]=useState('');
  const [writeMessage,setWriteMessage]=useState('');
  const [busy,setBusy]=useState(false),[needsCheck,setNeedsCheck]=useState(false);
  const writePending=useRef(false),checkRequired=useRef(false);
  const latestRenewal=useRef<{id:string;expiry:string}|null>(null);
  const targetRenewal=useRef<string|null>(null);
  const inputRef=useRef<HTMLInputElement>(null);
  const returnId=useRef<string|null>(null),changeButtons=useRef(new Map<string,HTMLButtonElement>());
  const checkRef=useRef<HTMLButtonElement>(null),messageRef=useRef<HTMLParagraphElement>(null),readRetryRef=useRef<HTMLButtonElement>(null);
  const focusedIntent=useRef<{from:HTMLElement;next:'input'|'return'|'result'}|null>(null);
  function marker(next:'input'|'return'|'result',from?:HTMLElement){
    if(from&&document.activeElement===from)focusedIntent.current={from,next};
  }
  useEffect(()=>{
    const mark=(event:FocusEvent)=>{
      if(focusedIntent.current&&event.target!==focusedIntent.current.from&&event.target!==document.body)focusedIntent.current=null;
    };
    document.addEventListener('focusin',mark);
    return ()=>document.removeEventListener('focusin',mark);
  },[]);
  useLayoutEffect(()=>{
    const intent=focusedIntent.current;
    if(!intent||busy||history.loading)return;
    const target=intent.next==='input'?inputRef.current:intent.next==='return'?(returnId.current?changeButtons.current.get(returnId.current):null):
      history.error?readRetryRef.current:needsCheck?checkRef.current:messageRef.current;
    if(!target)return;
    if(document.activeElement!==intent.from&&document.activeElement!==document.body)return;
    focusedIntent.current=null;target.focus({preventScroll:true});target.scrollIntoView({block:'nearest',behavior:'instant'});keepQueueControlVisible(target);
  },[history.loading,history.error,busy,renewing,needsCheck,writeMessage]);
  const reloadHistory=()=>{
    if(!alive.current||ended.current)return;
    pending.current=true;
    setHistory(old=>({identity,items:old.identity===identity?old.items:null,error:'',loading:true}));
    setReloadVersion(version=>version+1);
  };
  // No shared toast: even a successful response belongs to its original
  // account and vehicle. A rejected transport is not proof of no mutation.
  const runWrite=async(fn:()=>Promise<unknown>,success:string,failure:string,onConfirmed?:()=>void,renewal?:{id:string;expiry:string})=>{
    if(!alive.current||ended.current||pending.current||writePending.current||checkRequired.current||garageChecking)return;
    writePending.current=true;latestRenewal.current=renewal??null;setBusy(true);setWriteMessage('');
    try{
      await fn();
      if(!alive.current||ended.current)return;
      latestRenewal.current=null;onConfirmed?.();setWriteMessage(success);reloadHistory();
    }catch{
      if(!alive.current||ended.current)return;
      checkRequired.current=true;setNeedsCheck(true);setWriteMessage(failure);
    }finally{
      writePending.current=false;
      if(alive.current&&!ended.current)setBusy(false);
    }
  };
  useLayoutEffect(()=>{
    alive.current=true;
    const invalidate=()=>{
      ended.current=true;serialRef.current++;pending.current=false;trailing.current=false;latestRenewal.current=null;focusedIntent.current=null;targetRenewal.current=null;
      setHistory({identity,items:null,error:'',loading:false});
      setOpen(false);setRenewing(null);setExpiry('');setSavingError('');setWriteMessage('');setBusy(false);setNeedsCheck(false);setSessionEnded(true);
    };
    window.addEventListener('traksos-auth-session-change',invalidate);
    return ()=>{alive.current=false;serialRef.current++;pending.current=false;trailing.current=false;
      window.removeEventListener('traksos-auth-session-change',invalidate);};
  },[identity]);
  useEffect(()=>{
    if(ended.current)return;
    const serial=++serialRef.current;
    const requestedBy=identity;
    // A read already in flight when a mutation becomes uncertain cannot
    // establish its outcome. Only a read started after that failure may
    // release the retry fence.
    const startedAfterUncertainWrite=checkRequired.current;
    pending.current=true;trailing.current=false;
    setHistory(old=>({identity,items:old.identity===identity?old.items:null,error:'',loading:true}));
    const current=()=>alive.current&&!ended.current&&serial===serialRef.current&&identityRef.current===requestedBy;
    const publish=(items:any[]|null,error:string)=>{
      if(!current())return;
      pending.current=false;
      if(trailing.current){
        // Finish the in-flight GET instead of starving it with every event.
        // Do not publish a potentially obsolete intermediate snapshot.
        trailing.current=false;reloadHistory();return;
      }
      if(items!==null){
        const renewal=latestRenewal.current;
        const editing=targetRenewal.current;
        const exact=editing?items.filter(row=>row?.id===editing):[];
        const policy=exact.length===1&&exact[0].kind==='insurance'&&exact[0].status==='completed'?exact[0]:null;
        let finalMessage='';
        if(editing&&!policy){
          marker('result',inputRef.current??undefined);
          finalMessage='Полис больше недоступен для изменения срока. Дата не отправлена повторно.';
          setRenewing(null);setExpiry('');targetRenewal.current=null;
        }else if(renewal&&startedAfterUncertainWrite&&policy?.id===renewal.id&&
          typeof policy.policy_expires_on==='string'&&policy.policy_expires_on.slice(0,10)===renewal.expiry){
          finalMessage='Дата окончания в истории подтверждена: '+renewal.expiry+'.';
          setRenewing(null);setExpiry('');targetRenewal.current=null;
        }
        if(checkRequired.current&&startedAfterUncertainWrite){
          latestRenewal.current=null;checkRequired.current=false;setNeedsCheck(false);
          setWriteMessage(finalMessage||'История обновлена. Проверьте текущий результат перед повтором.');
        }else if(finalMessage)setWriteMessage(finalMessage);
      }
      setHistory({identity:requestedBy,items,error,loading:false});
    };
    get<any[]>(`/api/vehicles/${id}/service-history`).then(result=>{
      if(!Array.isArray(result)||result.some(row=>!row||typeof row.id!=='string'||typeof row.kind!=='string'||typeof row.status!=='string'))throw new Error('Некорректный ответ истории');
      publish(result,'');
    }).catch(e=>publish(null,e instanceof Error?e.message:'Не удалось получить историю'));
    return ()=>{serialRef.current++;pending.current=false;trailing.current=false;};
  },[identity,refreshVersion,reloadVersion,id]);
  useEffect(()=>onEvent(event=>{
    if(!alive.current||ended.current)return;
    if(event.type==='connection_restored'||(event.type==='vehicle_service'&&event.vehicleId===id)){
      if(pending.current)trailing.current=true;
      else reloadHistory();
    }
  }),[id]);
  useEffect(()=>{
    setOpen(false);setRenewing(null);setExpiry('');setSavingError('');targetRenewal.current=null;
    const show=(event:Event)=>{
      if(!ended.current&&(event as CustomEvent).detail?.vehicleId===id){
        setOpen(true);reloadHistory();
      }
    };
    window.addEventListener('traksos:open-vehicle-service-history',show);
    return ()=>window.removeEventListener('traksos:open-vehicle-service-history',show);
  },[identity,id]);
  const current=history.identity===identity?history:null;
  const items=current&&!current.error?current.items:null;
  const activeInsurance=(items??[]).filter(r=>r.kind==='insurance'&&
    !['completed','cancelled','rejected'].includes(r.status));
  if(sessionEnded)return <p role="status">Сессия изменилась. История услуг скрыта.</p>;
  if (!items) return <div className="stack" role="status">
    {current?.error ? <div className="banner warn" role="alert">
      Не удалось загрузить историю услуг: {current.error}
      <button ref={readRetryRef} type="button" className="btn ghost small" onClick={e=>{marker('result',e.currentTarget);reloadHistory();}}>
        Повторить загрузку истории
      </button>
    </div> : <div className="note">Загружаем историю страхования и техосмотра…</div>}
  </div>;
  const labels: Record<string, string> = {
    submitted: 'Подана', in_review: 'На рассмотрении', need_documents: 'Нужны документы',
    sent_to_partner: 'Передана партнёру', completed: 'Завершена',
    rejected: 'Отказ', cancelled: 'Отменена',
  };
  const statusHelp: Record<string, string> = {
    submitted: 'Заявка получена и ожидает рассмотрения.',
    in_review: 'Специалист проверяет вашу заявку.',
    need_documents: 'Для продолжения нужны дополнительные документы. Проверьте комментарий специалиста.',
    sent_to_partner: 'Заявка передана партнёру для выполнения услуги.',
    completed: 'Услуга выполнена. Информация сохранена в истории автомобиля.',
    rejected: 'Заявка отклонена. Причина указана в комментарии специалиста, если он добавлен.',
    cancelled: 'Заявка отменена и больше не обрабатывается.',
  };
  return (
    <div className="stack" onFocus={e=>keepQueueControlVisible(e.target)}>
      <button type="button" className="linkrow" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><b>Страхование и техосмотр · {items.length}</b>
          <small>{activeInsurance.length>0
            ? 'Активных страховых заявок: '+activeInsurance.length+' · отслеживайте этапы ниже'
            : 'Заявки, статусы и сроки полисов'}</small></span>
        <span aria-hidden="true">{open ? '˄' : '˅'}</span>
      </button>
      {current?.loading&&<p className="note" role="status">Сверяем актуальную историю услуг…</p>}
      {writeMessage&&<p ref={messageRef} tabIndex={-1} role={needsCheck?'alert':'status'}>{writeMessage}</p>}
      {needsCheck&&<button ref={checkRef} type="button" className="btn ghost small" aria-disabled={!!current?.loading||busy} onClick={e=>{
        if(pending.current||writePending.current)return;
        marker('result',e.currentTarget);reloadHistory();
      }}>Проверить историю перед повтором</button>}
      {!open&&!hideActivePreview&&activeInsurance.length>0&&<section className="insurance-garage-active stack" aria-label="Активные страховые заявки">
        {activeInsurance.slice(0,2).map(r=>{
          const state=insurancePresentation(r.insurance_stage,r.status);
          return <article className={'insurance-garage-live tone-'+state.tone} key={r.id}>
            <div className="insurance-garage-live-head">
              <span className="insurance-step-title">МОЯ СТРАХОВКА · АКТИВНАЯ ЗАЯВКА</span>
              <span className="insurance-garage-pulse" aria-hidden="true">●</span>
            </div>
            <strong>{state.label}</strong>
            <p>{state.detail}</p>
            <span className="insurance-live-next">{state.next}</span>
            <div className="insurance-garage-live-foot">
              <small>Отправлена {fmtTime(r.created_at)}</small>
              {r.insurance_stage&&<a className="btn small" href={`#/insurance/request/${r.id}`}>
                Открыть заявку и предложения →</a>}
            </div>
          </article>;
        })}
        {activeInsurance.length>2&&<span className="note">
          Ещё {activeInsurance.length-2} активных страховых заявок · откройте всю историю выше
        </span>}
      </section>}
      {open && <div className="stack">
        {items.length === 0 && <span className="note">Пока нет заявок на страхование и техосмотр. После подачи они появятся здесь вместе с историей изменений.</span>}
        {items.map((r: any) => (
          <div key={r.id} className={'insurance-garage-history-item'+(r.kind==='insurance'?' insurance-garage-history-policy':'')}>
            <div className="insurance-garage-history-head">
              <b>{r.kind === 'insurance' ? 'Страхование' : 'Техосмотр'}</b>
              <span className={'pill '+(['completed'].includes(r.status)?'good':
                ['rejected','cancelled'].includes(r.status)?'bad':'accent')}>
                {r.kind==='insurance'?insurancePresentation(r.insurance_stage,r.status).label:(labels[r.status]??r.status)}
              </span>
            </div>
            {' · Подана '}{fmtTime(r.created_at)}
            {r.updated_at && <span> · Обновлена {fmtTime(r.updated_at)}</span>}
            {r.policy_expires_on && <span> · Дата окончания в истории: {String(r.policy_expires_on).slice(0, 10)}</span>}
             {r.kind==='insurance' && (r.policy_expires_on || r.status==='completed') && <p className="note">Запись в истории не подтверждает, что полис действует.</p>}
            <div>{r.kind==='insurance'?insurancePresentation(r.insurance_stage,r.status).detail:
              r.status==='completed'?'Партнёр завершил заявку в TrakSOS. Это не подтверждает выдачу официальной диагностической карты.':
              r.status==='sent_to_partner'?'Заявка назначена партнёру. Дата и место осмотра ещё не подтверждены этим статусом.':
              (statusHelp[r.status]??'Статус уточняется.')}</div>
            {r.kind==='inspection'&&['need_documents','sent_to_partner'].includes(r.status)&&<div className="stack">
              <span className="note">Для {r.status==='need_documents'?'уточнения защищённого способа передачи документов':'уточнения времени и места'} обратитесь в поддержку и укажите номер заявки {r.id}. Не отправляйте документы в общий чат без указаний сотрудника.</span>
              <a className="btn ghost small" href="#/support/new">Связаться с поддержкой</a>
            </div>}
            {r.staff_note && <div><b>Комментарий специалиста:</b> {r.staff_note}</div>}
            {r.kind === 'insurance' && r.insurance_stage && <a className="btn ghost small"
              href={`#/insurance/request/${r.id}`}>Открыть страховую переписку и предложения →</a>}
            {['submitted', 'in_review', 'need_documents'].includes(r.status) && (!isDriver || r.requested_by === me?.id) && (
              <button type="button" className="btn ghost small" disabled={busy||needsCheck||garageChecking||!!current?.loading}
                onClick={() => {
                  if(writePending.current||pending.current||checkRequired.current||ended.current)return;
                  if (!window.confirm('Отменить заявку? После отмены её нельзя будет возобновить.')) return;
                  void runWrite(()=>post(`/api/vehicle-service-requests/${r.id}/cancel`),'Отмена принята. История обновляется.','Отмена не подтверждена. Проверьте историю заявки перед повторной отправкой.');
                }}>
                Отменить заявку
              </button>
            )}
            {Array.isArray(r.events) && r.events.length > 0 && (
              <details>
                <summary>История изменений · {r.events.length}</summary>
                <div className="stack">
                  {r.events.map((event: any, index: number) => (
                    <div className="note" key={index}>
                      <b>{labels[event.status] ?? event.status}</b>
                      {' · '}{fmtTime(event.changed_at)}
                      {event.policy_expires_on && <span> · Срок полиса: {String(event.policy_expires_on).slice(0, 10)}</span>}
                      {event.note && <div>{event.note}</div>}
                    </div>
                  ))}
                </div>
              </details>
            )}
            {!isDriver && r.kind === 'insurance' && r.status === 'completed' && (
              <div className="stack">
                {renewing === r.id ? (
                  <div className="stack">
                    <p className="note">Изменяется только дата в истории и сроки напоминаний. Это не продление, покупка или выдача полиса.</p>
                     <label>Новая дата окончания полиса
                      <input ref={inputRef} type="date" value={expiry} disabled={busy||needsCheck} min={new Date(Date.now()+86400000).toISOString().slice(0, 10)}
                        aria-invalid={!!expiry&&!validFutureDate(expiry)||undefined}
                        onChange={(e) => {setExpiry(e.target.value);setSavingError('');}} />
                    </label>
                    {expiry&&!validFutureDate(expiry)&&
                      <p className="note" role="alert">Новая дата должна быть корректной и позже сегодняшнего дня.</p>}
                    {savingError&&<div className="banner warn" role="alert">{savingError}</div>}
                    <div className="row">
                      <button className="btn small" disabled={busy||needsCheck||!validFutureDate(expiry)} aria-disabled={garageChecking||!!current?.loading} onClick={e => {
                        if(garageChecking||pending.current||!validFutureDate(expiry))return;
                        marker('result',e.currentTarget);
                        void runWrite(()=>patch(`/api/vehicle-service-requests/${r.id}/renewal`,{expiresOn:expiry}),
                          'Изменение даты в истории принято. История обновляется.','Изменение даты в истории не подтверждено. Проверьте историю заявки перед повторной отправкой.',
                          ()=>{targetRenewal.current=null;setRenewing(null);setSavingError('');},{id:r.id,expiry});
                      }}>Сохранить срок</button>
                      <button className="btn ghost small" disabled={busy||needsCheck}
                        onClick={e=>{returnId.current=r.id;marker('return',e.currentTarget);targetRenewal.current=null;setRenewing(null);setSavingError('');}}>Отмена</button>
                    </div>
                  </div>
                ) : <button ref={node=>{if(node)changeButtons.current.set(r.id,node);else changeButtons.current.delete(r.id);}} className="btn ghost small" disabled={busy||needsCheck} aria-disabled={garageChecking||!!current?.loading} onClick={e => {
                  if(garageChecking||pending.current)return;
                  marker('input',e.currentTarget);targetRenewal.current=r.id;
                  setExpiry(typeof r.policy_expires_on==='string'?r.policy_expires_on.slice(0,10):'');setSavingError('');setRenewing(r.id);
                }}>Указать новый срок полиса</button>}
              </div>
            )}
          </div>
        ))}
      </div>}
    </div>
  );
}

