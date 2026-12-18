import './orderCinematic.css';
import './noPerformerApproved20261123.css';
import { APPROVED_VISUALS } from '../approvedVisuals.ts';
import { RecommendService } from './base.tsx';
import { DestinationCard } from './DestinationCard.tsx';
import {OrderBeforeDeparture} from './orderBeforeDepartureCard20261216.tsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, post, rub, fmtTime, getToken, getSessionEpoch, ApiError } from '../api.ts';
import {chatRecoveryKey,chatRecoveryDigest,readChatRecovery,writeChatRecovery,clearChatRecovery,type ChatRecovery} from '../chatRecovery.ts';
import { SERVICES, STATUS, STEPS, STEP_NAMES, CONSULT_HINTS, CONSULT_CONF } from '../dict.ts';
import { go } from '../ui.tsx';
import { saveOrderPrefill } from '../orderPrefill.ts';
import { useLoad, useAction, useMe, Loading, Back, RubInput, Field, useToast, VehicleFields } from '../ui.tsx';
import { onEvent } from '../api.ts';
import { Search, OfferForm } from './search.tsx';
import { RoadsideMap } from './roadsideMap.tsx';
import { projectPerformerTracking, acceptPerformerLocationEvent, type PerformerLocationEvent } from './performerTracking.ts';
import { AdminRouteMap } from './AdminRouteMap.tsx';
import { EcuOrderPanel } from './ecuHandoffs.tsx';
import { OrderContinuations } from './continuations.tsx';
import { OrderTimeline } from './OrderTimeline.tsx';
import { OrderDropControl } from './orderDropControl.tsx';
import { validateWorkResultDraft, workDraftStage, visibleWorkDraft, workRecoveryKey, readWorkRecovery, writeWorkRecovery, clearWorkRecovery, makeWorkRecovery, matchesWorkRecovery, type WorkRecovery, type WorkResultFields, type ScopedWorkDraft } from './workOrderResultValidation20261214.ts';
import {stageEvidence,clientConfirmed,adminResolved,stageDateLabel,validAdminReason} from './orderStageEvidence20261209.ts';
import { LocationSharing } from './performer.tsx';
import { RefundForm, payStatus } from './adminUser.tsx';
import { VehiclePhotoLink } from '../vehicleVisual.tsx';
import { OrderPhotoGallery } from './orderPhotos.tsx';
import { Cancel,useOrderCancelDraft } from './orderCancellation.tsx';
import { OrderPartsRecommendationPanel } from './orderPartsRecommendationPanel.tsx';
import { usePrivateRead } from './privateRead20261124.ts';
import {OrderTechBaseContext} from './orderTechBaseContext.tsx';
import { RoadConnectivityEntry } from './RoadConnectivityEntry.tsx';
import { RoadConnectivitySharing } from './RoadConnectivitySharing.tsx';
import { orderResultOptions, orderResultLabel } from './orderServiceCopy.ts';
import { WarrantyOrderPanel } from './warrantyClaims.tsx';
import { WORKS_TEXT_MAX, CONTEST_TEXT_MAX, validOrderFeedback, readOpenOrderTicket, paymentDate } from './orderRecoveryQa20261210.ts';
import { retryEventCount, retryReadback } from './orderSearchRetry.ts';
import {newConfirmDraft,newEmergencyDraft,appliedPoints,orderDecisionReadback} from './orderActionsQa20261210.ts';

type ConfirmMode=null|'menu'|'extras'|'not_done'|'refuse';
type ConfirmationDraft={mode:ConfirmMode;reasons:{extras:string;not_done:string};usePts:boolean;pts:number|null;initialized:boolean;pending:string;checking:boolean};
const emptyConfirmation=():ConfirmationDraft=>{const d=newConfirmDraft();return {mode:d.mode,reasons:d.reasons,usePts:d.usePts,pts:null,initialized:false,pending:'',checking:false};};
type EmergencyDraft={reason:string;open:boolean;pending:boolean;error:string;checking:boolean};
const emptyEmergency=():EmergencyDraft=>{const d=newEmergencyDraft();return {reason:d.reason,open:d.open,pending:d.pending,error:'',checking:false};};
type PerformerOrderTab = 'order' | 'client' | 'finance' | 'chat' | 'history' | 'vehicle';
export function Order({id,initialTab='order'}:{id:string;initialTab?:PerformerOrderTab}) {
  const {me,mode}=useMe();
  // A role, account, token or order change discards even in-memory chat resume data.
  return <OrderForSession key={JSON.stringify([me?.id??'guest',mode,id,getToken()])}
    id={id} initialTab={initialTab} userId={me?.id??'guest'}/>;
}
function OrderForSession({id,initialTab,userId}:{
  id:string;initialTab:PerformerOrderTab;userId:string;
}) {
  const currentClientSearch=useRef(false);
  const reconnectSearchFocus=useRef(false);
  const orderView=useRef<HTMLElement>(null);
  const o=usePrivateRead<any>(()=>get(`/api/orders/${id}`),
    'order:'+userId+':'+id,
    (e:any)=>{
      if(e.type==='connection_restored'){
        const root=orderView.current;
        if(currentClientSearch.current&&root&&(
          root.contains(document.activeElement)&&document.activeElement?.closest('[data-order-search]')||
          root.querySelector('[data-order-search] dialog[open]')
        ))reconnectSearchFocus.current=true;
        return true;
      }
      if(e.orderId!==id)return false;
      // The server explicitly marks availability-only events while searching.
      // Search reconciles these itself; an order reload would unmount its
      // keyboard target/dialog before the update can preserve or move focus.
      if(e.type==='order'&&e.offers===true&&e.status==='searching'&&currentClientSearch.current)return false;
      return e.type==='order'||e.type==='payment';
    });
  currentClientSearch.current=!o.loading&&o.data?.id===id&&o.data?.you==='client'&&o.data?.status==='searching';
  const cancelDraft=useOrderCancelDraft();
  const [cancelDraftNotice,setCancelDraftNotice]=useState('');
  useEffect(()=>{
    if(o.loading)return;
    if(cancelDraft.phase==='settled'){
      cancelDraft.change(o.data?.id===id&&o.data.status==='cancelled'?'confirmed':'unknown');
      return;
    }
    if(cancelDraft.phase==='unknown'&&o.data?.id===id&&o.data.status==='cancelled'){
      cancelDraft.change('confirmed');return;
    }
    if(cancelDraft.phase==='idle'&&cancelDraft.open&&o.data
      &&(o.data.status==='cancelled'||o.data.status==='completed'||!o.data.actions?.includes('cancel'))){
      cancelDraft.setOpen(false);cancelDraft.setReason('');
      setCancelDraftNotice('Состояние заявки изменилось. Отмена недоступна, выбранная причина не отправлялась.');
    }
  },[id,o.loading,o.data,o.error,cancelDraft.phase,cancelDraft.open]);
  const retryOrderButton=useRef<HTMLButtonElement>(null);
  const retryOrderHeading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    if(o.loading||!reconnectSearchFocus.current)return;
    reconnectSearchFocus.current=false;
    if(document.activeElement!==document.body)return;
    const target=o.data
      ? orderView.current?.querySelector<HTMLElement>('[data-order-search] .search-title')??retryOrderHeading.current
      : retryOrderButton.current;
    target?.focus({preventScroll:true});
  },[o.loading,o.data]);
  const retryOrderIntent=useRef<{button:HTMLButtonElement;handoff:boolean}|null>(null);
  useEffect(()=>{
    const onFocus=(event:FocusEvent)=>{
      const retry=retryOrderIntent.current;
      if(retry&&event.target!==retry.button)retry.handoff=false;
    };
    const onPointer=(event:PointerEvent)=>{
      const retry=retryOrderIntent.current;
      if(retry&&event.target instanceof Node&&!retry.button.contains(event.target))retry.handoff=false;
    };
    document.addEventListener('focusin',onFocus);
    document.addEventListener('pointerdown',onPointer,true);
    return ()=>{
      document.removeEventListener('focusin',onFocus);
      document.removeEventListener('pointerdown',onPointer,true);
    };
  },[]);
  useLayoutEffect(()=>{
    const retry=retryOrderIntent.current;
    if(!retry||o.loading)return;
    retryOrderIntent.current=null;
    const active=document.activeElement;
    if(!o.data||!retry.handoff||(active!==document.body&&active!==retry.button))return;
    retryOrderHeading.current?.focus({preventScroll:true});
    retryOrderHeading.current?.scrollIntoView({block:'center',behavior:'instant'});
  },[o.data,o.loading]);
  const retryOrder=()=>{
    if(o.loading||retryOrderIntent.current||!retryOrderButton.current)return;
    const button=retryOrderButton.current,active=document.activeElement;
    retryOrderIntent.current={button,handoff:active===button||active===document.body};
    void o.reload();
  };
  const [workDraft,setWorkDraft]=useState<ScopedWorkDraft|null>(null);
  const [workPhase,setWorkPhase]=useState<'initializing'|'idle'|'sending'|'checking'|'unknown'>('initializing');
  const [workNotice,setWorkNotice]=useState('');
  const workAttempt=useRef<WorkRecovery|null>(null);
  const workKey=useRef<string|null>(null);
  const workSendLock=useRef(false);
  const workMounted=useRef(false);
  const workSessionCurrent=(session:string|null)=>workMounted.current&&getToken()===session;
  const initializeWorkRecovery=async(session:string|null)=>{
    if(!session||!workSessionCurrent(session))return false;
    try{
      const key=await workRecoveryKey(session,userId,id);
      if(!workSessionCurrent(session))return false;
      const marker=readWorkRecovery(sessionStorage,key);
      workKey.current=key;workAttempt.current=marker;
      setWorkPhase(marker?'unknown':'idle');
      setWorkNotice(marker?'Есть неподтверждённая отправка результата. Сверьте заявку; повторная отправка заблокирована.':'');
      return true;
    }catch{
      if(workSessionCurrent(session)){
        workKey.current=null;setWorkPhase('unknown');
        setWorkNotice('Не удалось проверить сохранённую метку отправки. Отправка заблокирована; повторите сверку.');
      }
      return false;
    }
  };
  useEffect(()=>{
    workMounted.current=true;
    void initializeWorkRecovery(getToken());
    return()=>{workMounted.current=false;};
  },[id,userId]);
  const stage=workDraftStage(o.data,id);
  const activeWorkDraft=visibleWorkDraft(workDraft,stage);
  useEffect(()=>{
    // Pending reads unmount private panels; keep the draft hidden until an
    // authorized same-stage response arrives. Failed reads discard it.
    if(o.error||o.data)setWorkDraft(old=>visibleWorkDraft(old,stage));
  },[o.error,o.data,stage]);
  const changeWorkDraft=(fields:WorkResultFields)=>{
    if(stage&&workPhase==='idle'&&!workSendLock.current&&!workAttempt.current)setWorkDraft({...fields,stage});
  };
  // Persist only an opaque recovery marker before the write. A reload in this
  // tab must never silently turn an unresolved write into a fresh submission.
  const readWorkResult=async(session:string|null)=>{
    if(!session||!workSessionCurrent(session))return;
    setWorkPhase('checking');
    let matches=false;
    const marker=workAttempt.current,key=workKey.current;
    try{
      const latest=await get(`/api/orders/${id}`);
      matches=!!marker&&await matchesWorkRecovery(latest,id,session,marker);
    }catch{/* Failed reads prove nothing about the previous write. */}
    if(!workSessionCurrent(session))return;
    await o.reload();
    if(!workSessionCurrent(session))return;
    if(matches&&marker&&key){
      try{
        clearWorkRecovery(sessionStorage,key,marker);
        workAttempt.current=null;setWorkDraft(null);setWorkPhase('idle');
        setWorkNotice('Текущий результат и строки расходов подтверждены чтением заявки.');
        return;
      }catch{/* Do not unlock while the persisted marker cannot be cleared safely. */}
    }
    setWorkPhase('unknown');
    setWorkNotice('Результат отправки не подтверждён или метка не снята. Не отправляйте сумму повторно. Сверьте заявку ещё раз; если данные не совпадают, обратитесь в поддержку.');
  };
  const retryWorkResult=async()=>{
    if(workSendLock.current||workPhase!=='unknown'||o.data?.id!==id||o.data?.you!=='performer')return;
    const session=getToken();
    workSendLock.current=true;
    try{
      if(!workKey.current&&!await initializeWorkRecovery(session))return;
      if(workAttempt.current)await readWorkResult(session);
    }finally{workSendLock.current=false;}
  };
  const sendWorkResult=async(fields:WorkResultFields)=>{
    if(!stage||workPhase!=='idle'||workSendLock.current||workAttempt.current||!workKey.current)return;
    const validation=validateWorkResultDraft(fields.extras,fields.result,fields.note);
    if(validation.invalidExtras||validation.invalidNote)return;
    const session=getToken(),key=workKey.current;
    if(!session||!workSessionCurrent(session))return;
    const extras=fields.extras.map(x=>({name:x.name.trim(),amount:x.amount}));
    workSendLock.current=true;setWorkPhase('sending');setWorkNotice('');
    try{
      try{
        // The existing server preserves the saved note when it is omitted.
        const marker=await makeWorkRecovery(session,{extras,result:fields.result,note:fields.note||o.data?.resultNote||''});
        if(!workSessionCurrent(session))return;
        writeWorkRecovery(sessionStorage,key,marker);
        workAttempt.current=marker;
      }catch{
        if(workSessionCurrent(session)){
          workKey.current=null;setWorkPhase('unknown');
          setWorkNotice('Не удалось сохранить метку восстановления. Сумма не отправлена. Повторите сверку.');
        }
        return;
      }
      if(!workSessionCurrent(session))return;
      try{await post(`/api/orders/${id}/amount`,{extras,result:fields.result,note:fields.note||undefined});}
      catch{/* An uncertain response does not authorize another POST. */}
      await readWorkResult(session);
    }finally{workSendLock.current=false;}
  };
  const [confirmation,setConfirmation]=useState(emptyConfirmation);
  const [emergency,setEmergency]=useState(emptyEmergency);
  const [decisionNotice,setDecisionNotice]=useState('');
  const decisionLock=useRef(false);
  useEffect(()=>{
    if(o.error){
      // Hide private drafts on failed reads, but never treat a read failure as proof a write failed.
      setConfirmation(old=>({...emptyConfirmation(),pending:old.pending,checking:old.checking}));
      setEmergency(old=>({...emptyEmergency(),pending:old.pending,checking:old.checking,error:old.error}));
      return;
    }
    if(o.data&&(o.data.status!=='awaiting_confirmation'||o.data.unilateralClosure?.status==='disputed')){
      if(confirmation.reasons.extras||confirmation.reasons.not_done||emergency.reason)setDecisionNotice('Состояние заявки изменилось. Прежний черновик несогласия не отправлен автоматически.');
      setConfirmation(emptyConfirmation());setEmergency(emptyEmergency());
    }
  },[o.data?.status,o.data?.unilateralClosure?.status,o.error]); // eslint-disable-line
  const [perfPos, setPerfPos] = useState<PerformerLocationEvent | null>(null);
  const [online,setOnline]=useState(()=>navigator.onLine);
  const [departure,setDeparture]=useState<'idle'|'sending'|'uncertain'|'checked'>('idle');
  const departureLock=useRef(false);
  const departureSession=useRef(getToken());
  const departureMounted=useRef(false);
  useEffect(()=>{departureMounted.current=true;return()=>{departureMounted.current=false;};},[]);
  const isCurrentDeparture=()=>departureMounted.current&&getToken()===departureSession.current;
  const toast=useToast();
  const [retriedSearch,setRetriedSearch]=useState(false);
  useEffect(()=>setRetriedSearch(false),[id,userId]);
  const searchRetry=useSearchRetry(id,o.data?.events,confirmed=>{
    if(confirmed)setRetriedSearch(true);
    void o.reload();
  });
  useEffect(()=>{
    const sync=()=>{setOnline(navigator.onLine);if(navigator.onLine&&departure==='uncertain')void o.reload();};
    window.addEventListener('online',sync);window.addEventListener('offline',sync);
    return ()=>{window.removeEventListener('online',sync);window.removeEventListener('offline',sync);};
  },[departure,o.reload]);
  useEffect(()=>{if(o.data&&o.data.status!=='accepted')setDeparture('idle');},[o.data?.status]);
  const depart=async()=>{
    if(!isCurrentDeparture()||departureLock.current||!navigator.onLine||!o.data||o.data.you!=='performer'||o.data.status!=='accepted'||departure==='uncertain'||['pending_client','disputed'].includes(o.data.unilateralClosure?.status))return;
    departureLock.current=true;setDeparture('sending');
    try{
      await post('/api/orders/'+encodeURIComponent(id)+'/step',{action:'depart'});
      if(isCurrentDeparture()){setDeparture('uncertain');toast('Проверяем сохранённую отметку выезда');}
    }catch{if(isCurrentDeparture()){setDeparture('uncertain');toast('Ответ не подтверждён. Проверяем, сохранилась ли отметка.');}}
    finally{departureLock.current=false;if(isCurrentDeparture()&&navigator.onLine)void o.reload();}
  };
  const verifyDeparture=async()=>{
    if(!isCurrentDeparture()||departureLock.current||!navigator.onLine)return;
    departureLock.current=true;
    try{await o.reload();if(isCurrentDeparture())setDeparture('checked');}finally{departureLock.current=false;}
  };
  const performerId = typeof o.data?.performer?.id==='string' && o.data?.service!=='consult'
    && ['accepted','en_route'].includes(o.data?.status) ? o.data.performer.id : null;
  useEffect(() => {
    setPerfPos(null);
    if(!performerId)return;
    return onEvent(e => {
      if(e.type==='performer_location' && e.orderId===id)
        setPerfPos(previous=>acceptPerformerLocationEvent(previous,e,performerId,Date.now()));
    });
  }, [id,performerId]);

  useEffect(() => {
    if (!o.data || document.activeElement===retryOrderHeading.current || new URLSearchParams(location.hash.split('?')[1] || '').get('chat') !== '1') return;
    const timer = window.setTimeout(() => document.getElementById('order-chat')?.scrollIntoView({ behavior: 'auto', block: 'start' }), 60);
    return () => window.clearTimeout(timer);
  }, [id, !!o.data]); // eslint-disable-line
  const { mode } = useMe();
  const [ptab, setPtab] = useState<PerformerOrderTab>(initialTab);
  // Preserve only local draft and history boundary in this keyed session.
  // All server data and controls unmount during parent authorization refresh.
  // No chat bodies or draft are persisted to storage.
  const chatResume=useRef<ChatResume>({draft:'',oldest:null});
  useEffect(()=>{
    if(o.error)chatResume.current={draft:'',oldest:null};
  },[o.error]);
  const [chatOpen, setChatOpen] = useState(() => new URLSearchParams(location.hash.split('?')[1] || '').get('chat') === '1');
  // Layout preference only; survives a same-order read and is reset by OrderForSession's key.
  const [clientSearchCollapsed,setClientSearchCollapsed]=useState(false);
  useEffect(() => { setPtab(initialTab); }, [id, initialTab]);
  const backTo = mode === 'admin' ? 'admin' : mode === 'performer' ? 'work' : 'orders';
  if (!o.data) return <main className="stack"><Back to={backTo} />
    {cancelDraft.phase==='checking'&&<p role="status">Сверяем состояние заявки с сервером.</p>}
    {cancelDraft.phase==='unknown'&&<p role="status">Отмена не подтверждена. Повторите только загрузку заявки.</p>}
    {departure==='uncertain'&&<p role="status">Проверяем, сохранилась ли отметка выезда. Не повторяйте её без проверки.</p>}
    {workPhase!=='idle'&&<p role="status">Результат отправки проверяется. Повторите только загрузку заявки.</p>}
    <Loading error={o.error}/>{(o.error||retryOrderIntent.current)&&<button type="button" className="btn ghost small"
      ref={retryOrderButton} aria-disabled={o.loading} onClick={retryOrder}>Повторить загрузку заявки</button>}</main>;
  const d = o.data;
  const isPerformer = d.you === 'performer';
  const done = ['completed', 'cancelled'].includes(d.status);
  const isConsult = d.service === 'consult';
  const completedClientPayment=d.you==='client'&&d.status==='completed'&&d.paymentMethod!=='cash';

  return (
    <main ref={orderView}>
      <Back to={d.you === 'performer' ? 'work/jobs' : d.you === 'candidate' ? 'work' : d.you === 'admin' ? 'admin' : 'orders'} />
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1 tabIndex={-1} ref={retryOrderHeading}>№{d.number} · {SERVICES[d.service]?.name ?? d.service}</h1>
          <div className="sub">{d.isSos ? 'SOS · ' : ''}{fmtTime(d.createdAt)} · {isConsult ? 'по телефону, без выезда' : d.estimate?.zoneName}</div>
        </div>
        <span className={`pill ${d.unilateralClosure?.status==='disputed'?'warn':STATUS[d.status]?.tone}`}>
          {d.statusLabel || STATUS[d.status]?.name}</span>
      </div>

      {decisionNotice&&<p role="status" className="note">{decisionNotice}</p>}
      {isPerformer&&(workPhase!=='idle'||workNotice)&&<section className="card stack" aria-label="Сверка результата работы">
        <p role="status">{workPhase==='initializing'?'Проверяем наличие незавершённой отправки…':workPhase==='sending'?'Отправляем результат…':workPhase==='checking'?'Сверяем сохранённый результат…':workNotice}</p>
        {workPhase==='unknown'&&<button type="button" className="btn ghost" onClick={()=>void retryWorkResult()}>Повторить сверку результата</button>}
      </section>}
      {cancelDraftNotice&&<p role="status" className="note">{cancelDraftNotice}</p>}
      {completedClientPayment&&<section aria-labelledby="closed-work-payment" className="stack">
        <h2 id="closed-work-payment">Оплата завершённой заявки</h2>
        <p className="note">Работа завершена. Поступление денег проверяется отдельно по операциям ниже.</p>
        <PaymentsList id={id} admin={false}/>
      </section>}
      {d.status === 'cancelled' && <section className="card stack" aria-label="Расчёт отменённой заявки">
        <b>Заявка отменена</b>
        {!d.cancelBreakdown&&<span className="note">Расчёт отмены пока не подтверждён. Обычная оплата выполненных работ не ожидается.</span>}
        <span className="note">{d.cancelReason}</span>
        {d.cancelBreakdown && <div className="stack">
          <b>Расчёт отмены</b>
          <div className="between"><span>Этап</span><b>{({
            searching: 'До назначения', accepted: 'Принята, до выезда',
            en_route_first_half: 'Первая половина маршрута',
            en_route_second_half: 'Вторая половина маршрута',
            arrived: 'На месте', performer_fault: 'По вине исполнителя',
          } as Record<string, string>)[d.cancelBreakdown.stage] ?? 'По условиям заявки'}</b></div>
          <div className="between"><span>Удержание</span><b>{Math.round(Number(d.cancelBreakdown.share) * 100)}%</b></div>
          <div className="between"><span>Исполнителю за выезд</span><b>{rub(d.cancelBreakdown.toPerformer)}</b></div>
          <div className="between"><span>Сервисный сбор удержан</span><b>{rub(d.cancelBreakdown.platformKeeps)}</b></div>
          <div className="between"><span>Расчётный возврат</span><b>{rub(d.cancelBreakdown.refund)}</b></div>
          {d.cancelBreakdown.stageEvidence && <span className="note">Основание этапа: {d.cancelBreakdown.stageEvidence.source === 'performer_arrival_action'
            ? 'исполнитель самостоятельно отметил прибытие; GPS-подтверждения нет'
            : d.cancelBreakdown.stageEvidence.source === 'status_only'
              ? 'статус «в пути»; прохождение половины маршрута по GPS не подтверждено'
              : 'текущий статус заявки; GPS-подтверждения нет'}.</span>}
          <span className="note">Расчётный возврат — не подтверждение банковского возврата.</span>
        </div>}
        {d.cancellationPayment && <div className="stack">
          <b>Состояние оплаты и возврата</b>
          <div className="between"><span>Платёж</span><b>{({
            created: 'Создаётся', pending: 'Ожидает подтверждения',
            held: 'Средства зарезервированы', captured: 'Оплачен',
            cancelled: 'Отменён банком', refunded: 'Возвращён',
            partially_refunded: 'Частично удержан',
          } as Record<string, string>)[d.cancellationPayment.paymentStatus] ?? 'Проверяется'}</b></div>
          {d.cancellationPayment.operationStatus && <div className="between"><span>Банковская операция</span><b>{({
            prepared: 'Подготовлена', sending: 'В обработке',
            needs_review: 'Нужна проверка администратором',
            settled: 'Подтверждена банком',
          } as Record<string, string>)[d.cancellationPayment.operationStatus] ?? 'Проверяется'}</b></div>}
          {d.cancellationPayment.operationStatus === 'settled' && d.cancellationPayment.operationAction === 'capture' &&
            <div className="between"><span>Фактически удержано</span><b>{rub(d.cancellationPayment.amountToCapture)}</b></div>}
          {d.cancellationPayment.operationStatus === 'settled' && d.cancellationPayment.refundedAmount > 0 &&
            <div className="between"><span>Не удержано из резерва</span><b>{rub(d.cancellationPayment.refundedAmount)}</b></div>}
          <span className="note">Если средства были только зарезервированы, не удержанная сумма освобождается банком. Срок доступности зависит от банка.</span>
        </div>}
        {!d.cancellationPayment&&d.you!=='performer'&&d.paymentMethod!=='cash'&&<p className="note">Состояние резерва или возврата пока не подтверждено.</p>}
      </section>}
      {d.you==='client'&&d.status==='awaiting_owner'&&<p role="status" className="banner warn">Ждём решения владельца. Поиск ещё не запущен.</p>}
      {d.id===id && d.partsRecommendationsArchiveAvailable===true && d.status==='completed' && (d.you==='client'||isPerformer)
        && d.service!=='tow' && !isConsult &&
        <OrderPartsRecommendationPanel enabled={true} archived={true} accountId={userId} role={isPerformer?'master':'client'}
          orderId={id} vehicleId={d.vehicleId}/>}
      {d.you==='admin'&&d.status==='awaiting_confirmation'&&<a className="btn ghost small" href="#order-admin-resolution" onClick={e=>{e.preventDefault();document.getElementById('order-admin-resolution')?.scrollIntoView({block:'start'});}}>К разбору заявки</a>}
      {d.you==='client'&&!!d.performer&&!done&&!['searching','no_performer','awaiting_owner'].includes(d.status)&&
        <button className="btn ghost small" type="button" onClick={()=>{setChatOpen(true);requestAnimationFrame(()=>document.getElementById('order-chat')?.scrollIntoView({block:'start'}));}}>Связаться по заявке</button>}
      {isPerformer&&!isConsult&&!done&&!['pending_client','disputed'].includes(d.unilateralClosure?.status)&&['accepted','en_route','arrived','working'].includes(d.status)&&
        <div className="stack" aria-label="Ближайшее действие по заявке">
          {d.status==='accepted'&&<>
            {!online?<p role="status">Нет связи. Отметка выезда не отправлена{departure==='uncertain'?' повторно':''}. Когда появится связь, проверьте статус.</p>:
              departure==='uncertain'?<><p role="status">Не удалось подтвердить отметку выезда. Проверьте статус перед повтором.</p><button className="btn ghost" type="button" onClick={()=>void verifyDeparture()}>Проверить статус</button></>:
              <button className="btn" type="button" disabled={departure==='sending'} onClick={()=>void depart()}>{departure==='sending'?'Отправляем…':departure==='checked'?'Повторить отметку выезда':'Выехал'}</button>}
          </>}
          {d.status==='accepted'&&<OrderBeforeDeparture detail={d} orderId={id} accountId={userId} current={online&&!o.loading&&!o.error&&(departure==='idle'||departure==='checked')}/>}
          {d.status!=='accepted'&&<button type="button" className="btn ghost small" onClick={()=>{setPtab('order');requestAnimationFrame(()=>document.getElementById('order-performer-actions')?.scrollIntoView({block:'start'}));}}>{d.status==='en_route'?'К отметке прибытия':d.status==='arrived'?'К началу работ':'К действиям по работе'}</button>}
          <button type="button" className="btn ghost small" onClick={()=>{setPtab('chat');setChatOpen(true);}}>Связаться по заявке</button>
        </div>}
      {d.status==='no_performer' && d.you === 'client' && <Retry id={id} reason={d.absenceReason} retried={retriedSearch} control={searchRetry}/>}
      {mode==='client' && d.you==='client' && !isConsult && d.roadConnectivityAvailable===true &&
        <RoadConnectivityEntry accountId={userId} orderId={id} sharingAvailable={d.roadConnectivitySharingAvailable===true}/>}
      {mode==='performer' && isPerformer && !isConsult && d.roadConnectivitySharingAvailable===true &&
        <RoadConnectivitySharing accountId={userId} orderId={id} recipient={true}/>}
      {d.you === 'client' && d.vehicleId && <section aria-label="Автомобиль заявки и его история" className="order-vehicle-preview">
        <VehiclePhotoLink brand={d.vehicle?.brand ?? d.brand} model={d.vehicle?.model ?? d.model}
          year={d.vehicle?.year ?? d.year} plate={d.vehicle?.plate} href={`#/garage/${d.vehicleId}`} compact/>
      </section>}
      {isPerformer && ['accepted','en_route','arrived','working'].includes(d.status)
        && !location.hash.startsWith('#/admin/test-center') &&
        <section className="roadside-location-share" aria-label="Передача GPS при выезде">
          <b>GPS во время выезда</b>
          <LocationSharing />
        </section>}
      {(isPerformer || d.you === 'candidate') && <PerformerTabs tab={ptab === 'vehicle' ? 'client' : ptab} setTab={setPtab} full={isPerformer} />}
      {(isPerformer || d.you === 'candidate') && (ptab === 'client' || ptab === 'vehicle')
        ? <ClientTab id={id} canEdit={isPerformer} historyOnly={ptab === 'vehicle'} />
        : isPerformer && ptab === 'finance' ? <Money d={d} />
        : isPerformer && ptab === 'chat' ? <Chat id={id} status={d.status} open={chatOpen} setOpen={setChatOpen} resume={chatResume} authorizationSnapshot={d} />
        : isPerformer && ptab === 'history'
          ? <OrderTimeline events={d.events ?? []} createdAt={d.createdAt}
              acceptedAt={d.acceptedAt} arrivedAt={d.arrivedAt}
              completedAt={d.completedAt} isAdmin={false} />
        : <>
      {d.status === 'awaiting_owner' && <OwnerApproval d={d} onDone={o.reload} />}
      {d.status === 'searching' && (d.you === 'client' || d.you === 'admin') && <Search d={d} onChosen={o.reload} collapsed={clientSearchCollapsed} onCollapsedChange={setClientSearchCollapsed} />}
      {d.status === 'searching' && d.actions?.includes('cancel') && !isPerformer && <Cancel id={id} status={d.status} consult={isConsult} onDone={o.reload} draft={cancelDraft} />}
      {d.you === 'candidate' && <CandidateView d={d} onDone={o.reload} />}

      {!isConsult && d.you !== 'candidate' && <Steps status={d.status} service={d.service} events={d.events} unilateralStatus={d.unilateralClosure?.status} />}
      {isPerformer && <section id="order-performer-actions">{isConsult ? <ConsultFinish d={d} onDone={o.reload} /> : <PerformerActions d={d} onDone={o.reload} draft={activeWorkDraft} onDraftChange={changeWorkDraft} workSending={workPhase!=='idle'} onSend={sendWorkResult} />}</section>}
      {isConsult && !isPerformer && d.you !== 'candidate' && <ConsultClient d={d} />}
      {d.consultFrom?.hint && <ConsultHintCard from={d.consultFrom} />}


      {d.performer && !isPerformer && <PerformerCard p={d.performer} pos={perfPos} consult={isConsult} to={d.lat != null ? { lat: d.lat, lng: d.lng } : null} moving={['accepted', 'en_route'].includes(d.status)} lateMinutes={d.lateMinutes} />}
      {isPerformer && <ClientCard d={d} />}
      {d.service === 'tow' && !isPerformer && d.you !== 'candidate' && d.destination && <TowInfo d={d} />}

      {/* A failed search is not a booked call-out. Preserve actual payment history
          below, but never advertise an estimated future visit as "Цена". */}
      {d.you !== 'candidate' && !['searching','no_performer'].includes(d.status)
        && !isPerformer && <Money d={d} />}

      {d.you === 'admin' && <AdminPanel d={d} onDone={o.reload} />}
      {d.you === 'admin' && !isConsult && <AdminRouteMap orderId={id} />}
      {(d.you === 'client' || d.you === 'admin') && <OrderTimeline
        events={d.events} createdAt={d.createdAt} acceptedAt={d.acceptedAt}
        arrivedAt={d.arrivedAt} completedAt={d.completedAt} isAdmin={d.you === 'admin'} />}
      {(d.you === 'client' || d.you === 'admin') && d.paymentMethod !== 'cash' && !completedClientPayment &&
        <PaymentsList id={id} admin={d.you === 'admin'} noPerformer={d.status==='no_performer'} />}

      {!isPerformer && ['arrived', 'working'].includes(d.status) && d.service !== 'consult' && <WorkInProgress d={d} />}
      {d.you !== 'candidate' && d.you !== 'admin' && d.service !== 'tow' && d.service !== 'consult' && ['arrived', 'working'].includes(d.status) && <PartPicker d={d} onDone={o.reload} performer={isPerformer} />}
      {d.id===id && d.partsRecommendationsAvailable===true && (d.you==='client'||isPerformer)
        && d.service!=='tow' && !isConsult && ['arrived','working','awaiting_confirmation'].includes(d.status) &&
        <OrderPartsRecommendationPanel enabled={true} accountId={userId} role={isPerformer?'master':'client'}
          orderId={id} vehicleId={d.vehicleId}/>}
      {d.you==='admin'&&d.status==='awaiting_confirmation'&&<p className="note" role="status">Итог передан на согласование. Администратор не подтверждает работу от имени клиента; решение площадки оформляется отдельно.</p>}
      {d.you==='client' && d.status === 'awaiting_confirmation' && (
        d.unilateralClosure
          ? <EmergencyClientResponse d={d} onDone={o.reload} draft={emergency} setDraft={setEmergency} lock={decisionLock} />
          : isConsult ? <ConsultConfirm d={d} onDone={o.reload} /> : <ConfirmAmount d={d} onDone={o.reload} draft={confirmation} setDraft={setConfirmation} lock={decisionLock} />
      )}
      {d.recommendedCenter && !isPerformer && d.you !== 'candidate' && (
        <div className="banner good col">
          <b>Мастер советует сервис «{d.recommendedCenter.name}»</b>
          <span className="note">{d.recommendedCenter.address} · по совету мастера — скидка в счёте.</span>
          <a className="btn small" href={`#/services/${d.recommendedCenter.id}/book?from=${d.id}`}>Записаться</a>
        </div>
      )}
      <OrderContinuations order={d} />
      <EcuOrderPanel order={d} />
      <OrderPhotoGallery orderId={id}/>
      {d.status === 'completed' && <Review id={id} you={d.you} />}
      {d.status==='completed'&&d.you==='client'&&<WorksCheck id={id} number={d.number}/>}
      {d.status==='completed' && d.you==='client' &&
        <WarrantyOrderPanel key={userId+':'+id} orderId={id} repair={!isConsult&&d.service!=='tow'}/>}

      {!isPerformer && d.status !== 'searching' && d.status !== 'no_performer' && <section id="order-chat"><Chat id={id} status={d.status} open={chatOpen} setOpen={setChatOpen} resume={chatResume} authorizationSnapshot={d} /></section>}
      </>}

      {d.you !== 'admin' && d.you !== 'candidate' && !(d.you === 'client' && d.status === 'no_performer') &&
        <a className="btn ghost" href={`#/support/new?order=${d.id}`}>Позвать поддержку</a>}
      {!done && d.status !== 'searching' && d.actions.includes('cancel') && !isPerformer && !(isConsult && d.status === 'awaiting_confirmation') && <Cancel id={id} status={d.status} consult={isConsult} onDone={o.reload} draft={cancelDraft} />}
      {!done && !d.actions?.includes('cancel') && d.you==='client' &&
        ['checking','settled','unknown','sending'].includes(cancelDraft.phase) &&
        <Cancel id={id} status={d.status} consult={isConsult} onDone={o.reload} draft={cancelDraft} />}
    </main>
  );
}

/** Водитель заказал дороже лимита: владелец подтверждает, водитель ждёт */
function OwnerApproval({ d, onDone }: { d: any; onDone: () => void }) {
  const { me } = useMe();
  const { busy, run } = useAction();
  const [why, setWhy] = useState('');
  if (me?.owner_id || d.you !== 'client') return <div className="banner warn col"><b>Ждёт подтверждения владельца</b><span className="note">{d.ownerNote ? `Причина: ${d.ownerNote}. ` : ''}Владельцу пришло уведомление. SOS — без подтверждения, всегда.</span></div>;
  return (
    <div className="card hi">
      <b>Водитель просит подтвердить заказ</b>
      <span className="note">{d.ownerNote} · выезд {rub(d.money?.callOut ?? d.estimate?.callOut)}</span>
      <div className="grid2">
        <button className="btn" disabled={busy} onClick={async () => { if (await run(() => post(`/api/orders/${d.id}/owner-decision`, { approve: true }), 'Подтверждено — ищем исполнителя')) onDone(); }}>Подтвердить</button>
        <button className="btn ghost" disabled={busy} onClick={async () => { if (await run(() => post(`/api/orders/${d.id}/owner-decision`, { approve: false, reason: why || undefined }), 'Отклонено — водитель увидит в чате')) onDone(); }}>Отклонить</button>
      </div>
      <input className="field" placeholder="Причина отказа — водитель увидит (по желанию)" value={why} onChange={(e) => setWhy(e.target.value)} />
    </div>
  );
}

const TOW_STEP_NAMES: Record<string, string> = { ...STEP_NAMES, accepted: 'Эвакуатор выбран', arrived: 'На месте', working: 'Эвакуация', awaiting_confirmation: 'Итог · сумма' };
const CARGO: Record<string, string> = { tractor: 'Тягач', semitrailer: 'Полуприцеп', coupling: 'Сцепка целиком', truck12: 'Грузовик до 12 т', bus: 'Автобус', special: 'Спецтехника' };
const LOADED: Record<string, string> = { empty: 'пустой', loaded: 'гружёный', adr: 'опасный груз ADR' };

function TowInfo({ d }: { d: any }) {
  return (
    <div className="card">
      <dl className="kv">
        <dt>Откуда</dt><dd>{d.address ?? d.estimate?.zoneName}</dd>
        <dt>Куда</dt><dd>{d.destination}</dd>
        {d.cargo && <><dt>Что везём</dt><dd>{CARGO[d.cargo]}{d.loaded ? `, ${LOADED[d.loaded]}` : ''}</dd></>}
        {d.driverOnSite != null && <><dt>Водитель</dt><dd>{d.driverOnSite ? 'на месте, ключи у него' : 'не на месте'}</dd></>}
      </dl>
    </div>
  );
}

/** Исполнитель, которому предложена заявка: подробности и отклик */
function CandidateView({ d, onDone }: { d: any; onDone: () => void }) {
  if (d.status !== 'searching') return <div className="card"><b>Заявка уже у другого исполнителя</b></div>;
  return (
    <div className="stack">
      <div className="card">
        <dl className="kv">
          <dt>Машина</dt><dd>{[d.brand, d.model, d.year].filter(Boolean).join(' ') || '—'}</dd>
          <dt>Где</dt><dd>{d.service === 'consult' ? 'По телефону — без выезда' : d.address ?? d.estimate?.zoneName}</dd>
          {d.destination && <><dt>Куда</dt><dd>{d.destination}</dd></>}
          {d.cargo && <><dt>Что везём</dt><dd>{CARGO[d.cargo]}{d.loaded ? `, ${LOADED[d.loaded]}` : ''}</dd></>}
          {d.description && <><dt>Что случилось</dt><dd>{d.description}</dd></>}
          {d.site && <><dt>Условия</dt><dd><SitePills site={d.site} /></dd></>}
          {d.estimate?.hour != null && <><dt>Час работы</dt><dd>{rub(d.estimate.hour)} — или по вашему профилю</dd></>}
        </dl>
      </div>
      {d.limits && <OfferForm orderId={d.id} limits={d.limits} onDone={onDone} />}
      <span className="note">Клиент видит ваш рейтинг, подачу и цену. Контакты откроются, когда он выберет вас.</span>
    </div>
  );
}

function Steps({ status, service, events = [], unilateralStatus }: { status: string; service: string; unilateralStatus?: string; events?: Array<{type:string;created_at:string}> }) {
  const names = service === 'tow' ? TOW_STEP_NAMES : STEP_NAMES;
  const sequence = STEPS;
  const current = sequence.indexOf(status);
  const finished = status === 'completed';
  // Progress measures only stages with recorded evidence, not work, time or distance.
  const evidence=stageEvidence(events);
  const confirmedCount=sequence.filter(step=>evidence.has(step)).length;
  const progress=Math.round(confirmedCount/Math.max(1,sequence.length)*100);
  const stopped = status === 'cancelled' || status === 'no_performer';
  const awaitingOwner = status === 'awaiting_owner';
  const showProgress = !stopped && !awaitingOwner;
  const stageTime=(step:string)=>{const at=evidence.get(step);return at?stageDateLabel(at):null;};
  const heading = unilateralStatus==='pending_client' ? 'Работа сдана · ожидаем ответ клиента'
    : unilateralStatus==='disputed' ? 'Работа сдана · разбирательство'
    : finished ? 'Заявка выполнена' : status === 'cancelled' ? 'Заявка отменена' : status === 'no_performer' ? 'Исполнитель не найден'
    : status === 'en_route' ? 'Исполнитель в пути'
    : status === 'arrived' ? 'Исполнитель на месте'
    : status === 'working' ? 'Работа выполняется'
    : status === 'accepted' ? 'Исполнитель назначен'
    : status === 'searching' ? 'Ищем исполнителя'
    : status === 'awaiting_owner' ? 'Ожидаем подтверждения владельца'
    : status === 'awaiting_confirmation' ? 'Ожидаем подтверждения стоимости'
    : 'Ход выполнения заявки';
  return <section className="cinematic-status" aria-label="Этапы выполнения заявки">
    <div className="cinematic-status-glow" aria-hidden="true" />
    <header className="cinematic-status-header">
      <div><span className="cinematic-status-eyebrow">TRAKSOS · LIVE STATUS</span>
        <h2>{heading}</h2>
        <p>{finished ? 'Заявка закрыта; отмечены только этапы с серверными событиями' : status === 'cancelled' ? 'Дальнейшее выполнение остановлено'
          : 'Этапы обновляются по мере действий участников заявки'}</p>
      </div>
      <span className="cinematic-status-counter" aria-label={showProgress ? `Подтверждено событиями: ${confirmedCount} из ${sequence.length} этапов` : awaitingOwner ? "Ожидается решение владельца" : "Выполнение остановлено"}>{showProgress ? <>{progress}<small>%</small></> : "—"}</span>
    </header>
    {showProgress && <div className="cinematic-status-meter" role="progressbar" aria-label="Доля этапов с серверными событиями"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
      <span style={{width:`${progress}%`}}/>
    </div>}
    <ol className="cinematic-status-steps">
      {sequence.map((step, index) => {
        const recorded=evidence.has(step);
        const done=recorded;
        const now=!finished&&!stopped&&!awaitingOwner&&unilateralStatus!=='disputed'&&current===index;
        const recordedTime = stageTime(step);
        return <li key={step} className={done ? 'is-done' : now ? 'is-current' : 'is-next'}
          aria-current={now ? 'step' : undefined}>
          <span className="cinematic-status-node" aria-hidden="true">{done ? '✓' : String(index + 1).padStart(2, '0')}</span>
          <span className="cinematic-status-step-label">{names[step] ?? step}</span>
          {recordedTime && <small className="cinematic-status-stage-time">{recordedTime}</small>}
          {finished&&!recorded&&<small>Нет отдельной отметки</small>}
          {now && <span className="cinematic-status-live"><i/>Сейчас</span>}
        </li>;
      })}
    </ol>
    {awaitingOwner && <p className="cinematic-status-stop">Поиск исполнителя ещё не начался: ожидаем подтверждения владельца транспорта.</p>}
    {stopped && <p className="cinematic-status-stop">{status === 'cancelled' ? 'Выполнение остановлено. Доступные события и время отмены показаны в журнале ниже.' : 'Поиск завершился без исполнителя. Доступные события поиска показаны в журнале ниже.'}</p>}
    <p className="cinematic-status-footnote">Процент показывает положение в последовательности этапов, а не объём выполненной работы или оставшееся время. Статусы отражают зафиксированные действия; GPS, КПП и расчёт оплаты проверяются отдельно.</p>
  </section>;
}

function PerformerCard({p,pos,consult,to,moving,lateMinutes}:{
  p:any;pos:PerformerLocationEvent|null;consult?:boolean;
  to?:{lat:number;lng:number}|null;moving?:boolean;lateMinutes?:number;
}){
  const [,refreshClock]=useState(0);
  const synthetic=String(p.id??'').startsWith('demo-');
  const tracking=projectPerformerTracking({
    snapshot:moving?{lat:p.lat,lng:p.lng}:null,
    snapshotAt:moving&&p.location_at?Date.parse(p.location_at):null,
    live:moving?pos:null,performerId:typeof p.id==='string'?p.id:null,destination:to??null,consult:!!consult,moving:!!moving,synthetic,now:Date.now(),
  });
  const {point:at,at:lastAt,fresh,estimate}=tracking;
  useEffect(()=>{
    if(consult || lastAt==null)return;
    const refresh=()=>refreshClock(n=>n+1);
    const timer=window.setInterval(refresh,1000);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[consult,lastAt]);
  return <div className="card roadside-performer-card">
    <div className="between">
      <b>{p.name??'Исполнитель'}</b>
      <span className="pill">{p.rating?`★ ${p.rating.toFixed(1)} · ${p.rating_count}`:'Новый мастер'}</span>
    </div>
    {p.car&&!consult&&<span className="note">Приедет на: {p.car.brand}{p.car.color?`, ${p.car.color}`:''}, {p.car.plate}</span>}
    {!consult&&moving&&<div className="roadside-tracking-status">
      <span aria-hidden="true">{fresh?'●':'○'}</span>
      <b>{synthetic?'Демонстрационная GPS-точка':fresh?'GPS исполнителя обновлялся недавно':at?'Последняя GPS-точка не подтверждена сейчас':'Ждём геолокацию исполнителя'}</b>
      <small>{fresh?'Координаты обновляются, пока устройство передаёт их на сервер.':
        'Местоположение не подтверждено сейчас. Не используйте старую точку как текущую.'}</small>
    </div>}
    {estimate&&<div className="roadside-eta">
      <b>{estimate.km<=0.1?'Исполнитель рядом по GPS · ждём отметку прибытия':<>Ориентир: около {estimate.minutes} мин · {String(Math.round(estimate.km*10)/10).replace('.',',')} км</>}</b>
      <small>Грубая оценка без учёта маршрута, трафика и ограничений для грузовиков — не обещание времени прибытия.</small>
    </div>}
    {!consult&&moving&&Number.isFinite(lateMinutes)&&Number(lateMinutes)>0&&<div className="banner warn" role="status">Исполнитель сообщил о задержке: +{lateMinutes} мин. Это отдельное сообщение, не пересчитанный GPS-маршрут.</div>}
    {!consult&&moving&&<RoadsideMap point={at} kind="performer" updatedAt={lastAt}
      synthetic={synthetic}/>}
    <span className="note">Общение — через чат заявки. Личные номера скрыты.</span>
  </div>;
}

function ClientCard({ d }: { d: any }) {
  return (
    <div className="card">
      <VehiclePhotoLink brand={d.vehicle?.brand ?? d.brand} model={d.vehicle?.model ?? d.model}
        year={d.vehicle?.year ?? d.year} plate={d.vehicle?.plate} href={`#/order/${d.id}/vehicle`} />
      <dl className="kv">
        <dt>Клиент</dt><dd>{d.client?.company_name ?? d.client?.name ?? 'Клиент'}{d.client?.rating ? ` · ★ ${d.client.rating.toFixed(1)}` : ''}</dd>
        <dt>Машина</dt><dd>{d.vehicle ? `${d.vehicle.brand} ${d.vehicle.model ?? ''} ${d.vehicle.year ?? ''} · ${d.vehicle.plate ?? ''}` : [d.brand, d.model, d.year].filter(Boolean).join(' ') || '—'}</dd>
        <dt>Где</dt><dd>{d.service === 'consult' ? 'По телефону — без выезда' : d.address ?? d.estimate?.zoneName}</dd>
        {d.description && <><dt>Что случилось</dt><dd>{d.description}</dd></>}
        {d.site && <><dt>Условия</dt><dd><SitePills site={d.site} /></dd></>}
      </dl>
      {d.service !== 'consult' && <DestinationCard key={d.id} point={{ lat: d.lat, lng: d.lng, address: d.address }} />}
    </div>
  );
}

/** Правило тарификации одной фразой — его видят и клиент, и мастер */
export function billingRule(step: number) {
  return step === 30
    ? 'Время работы считается по получасам: начатые полчаса — полные полчаса.'
    : 'Каждый начатый час работы считается полным — даже если работа заняла 10 минут.';
}
const hrs = (units: number, step: number) => `${String((units * step) / 60).replace('.', ',')} ч`;
const dur = (min: number) => min >= 60 ? `${Math.floor(min / 60)} ч ${min % 60} мин` : `${min} мин`;

/** Живая разбивка по таймеру — так же считает сервер */
function liveBill(d: any, now: number, extras: { name: string; amount: number }[]) {
  if (d.status === 'awaiting_confirmation' && d.bill) return { ...d.bill, extras, extrasSum: extras.reduce((s, x) => s + x.amount, 0) };
  const step = d.billingStep === 30 ? 30 : 60;
  const hour = d.service === 'tow' ? null : d.estimate?.hour ?? null;
  let waitMinutes = d.waitMinutes ?? 0;
  if (d.waitStartedAt) waitMinutes += Math.max(1, Math.round((now - new Date(d.waitStartedAt).getTime()) / 60000));
  const from = d.arrivedAt ?? d.workStartedAt;
  const work = from ? Math.max(0, Math.floor((now - new Date(from).getTime()) / 60000)) : null;
  const minutes = work == null ? 0 : Math.max(0, work - waitMinutes);
  const units = hour == null || work == null ? 0 : Math.max(1, Math.ceil(minutes / step));
  const time = hour == null ? 0 : Math.round((hour * units * step) / 60);
  const wait = d.waitRate && waitMinutes ? Math.round((d.waitRate * waitMinutes) / 60 / 100) * 100 : 0;
  const extrasSum = extras.reduce((s, x) => s + x.amount, 0);
  return { minutes, step, units, hour, time, waitMinutes, waitRate: d.waitRate, wait, extras, extrasSum, total: time + wait + extrasSum };
}

/** Строки суммы за работу: время, ожидание, каждая доп. позиция */
function BillRows({ b }: { b: any }) {
  return <>
    {b.units > 0 && <div className="sum"><span>Работа · {hrs(b.units, b.step)} × {rub(b.hour)}<small className="note" style={{ display: 'block' }}>по таймеру {dur(b.minutes)}</small></span><span>{rub(b.time)}</span></div>}
    {b.waitMinutes > 0 && <div className="sum"><span>Ожидание запчасти · {b.waitMinutes} мин{b.waitRate==null?' · ставка не задана':''}</span><span>{rub(b.wait)}</span></div>}
    {(b.extras ?? []).map((x: any, i: number) => <div key={i} className="sum"><span>{x.name}</span><span>{rub(x.amount)}</span></div>)}
  </>;
}

function Money({ d }: { d: any }) {
  const m = d.money;
  if(d.status==='cancelled')return null;
  const proposed = ['awaiting_confirmation', 'completed'].includes(d.status) || m.work > 0;
  const confirmed=clientConfirmed(d.status,d.events??[]);
  const resolved=adminResolved(d.status,d.events??[]);
  if (d.you === 'performer') return (
    <div className="card" aria-label="Финансовый расчёт исполнителя">
      <b>Ваш расчёт по заявке</b>
      <div className="sum"><span>Стоимость услуги</span><span>{rub(m.amount)}</span></div>
      {proposed && <>
        <div className="sum"><span>Комиссия TrakSOS ({m.commissionPct ?? 5}%, внутри цены)</span><span>−{rub(m.commission ?? 0)}</span></div>
        {!!m.pointsCommission && <div className="sum"><span>Часть комиссии оплачена баллами</span><span>+{rub(m.pointsCommission)}</span></div>}
        <div className="hr" />
        <div className="sum total"><span>{confirmed||resolved?'Расчётная выплата':'Предварительная выплата'}</span><span>{rub(m.payout ?? m.amount)}</span></div>
      </>}
      {!proposed && <span className="note">Комиссия удерживается из стоимости вашей услуги. Окончательный расчёт появится после выполнения работ.</span>}
      {d.paymentMethod === 'cash' && proposed && m.cashToCollect != null && <>
        <div className="sum"><span>{confirmed?'Согласованная сумма наличными':resolved?'Сумма по решению площадки':'Предложено наличными — не подтверждено'}</span><b>{rub(m.cashToCollect)}</b></div>
        <span className="note">{confirmed?'Согласование суммы не подтверждает получение денег.':resolved?'Решение площадки не подтверждает получение денег.':'Не принимайте оплату по этой сумме до подтверждения расчёта.'} Клиентская разбивка вам не показывается. Обязательство перед TrakSOS отражается в разделе «Финансы».</span>
      </>}
      {d.paymentMethod === 'cash' && !proposed && <span className="note">После согласования работ здесь появится точная сумма наличных к приёму. Не принимайте оплату по предварительной оценке.</span>}
    </div>
  );
  if (d.service === 'consult') return (
    <div className="card">
      <div className="sum total"><span>Консультация</span><span>{rub(m.callOut)}</span></div>
      {m.discount > 0 && d.you !== 'performer' && <div className="sum" style={{ color: 'var(--good-fg)' }}><span>Скидка{d.discountReason ? ` · ${d.discountReason}` : ''}</span><span>−{rub(m.discount)}</span></div>}
      <span className="note">{d.you === 'performer' ? 'Фиксированная цена. Вам — за вычетом комиссии площадки.' : 'Фиксированная цена, сбор уже внутри. Выезд и работа сюда не входят.'}</span>
    </div>
  );
  return (
    <div className="card">
      <b>{proposed ? (confirmed?'Согласованная сумма':resolved?'Сумма по решению площадки':'Предложенная сумма') : 'Цена'}</b>
      <div className="sum"><span>Выезд{d.groupTrip ? ' (совместный)' : ''}{d.night ? ' · ночь' : ''}</span><span>{rub(m.callOut)}</span></div>
      {proposed ? (d.bill ? <BillRows b={d.bill} /> : <div className="sum"><span>Работа</span><span>{rub(m.work)}</span></div>)
        : d.estimate?.hour != null && <div className="sum"><span>Час работы</span><span>{rub(d.estimate.hour)}</span></div>}
      {proposed && m.clientFee > 0 && <div className="sum"><span>Сервисный сбор<small className="note" style={{ display: 'block' }}>{d.you === 'performer' ? '' : 'на рекламу, поддержку и развитие платформы'}</small></span><span>{rub(m.clientFee)}</span></div>}
      {m.discount > 0 && d.you !== 'performer' && <div className="sum" style={{ color: 'var(--good-fg)' }}><span>Скидка{d.discountReason ? ` · ${d.discountReason}` : ''}</span><span>−{rub(m.discount)}</span></div>}
      {proposed && <><div className="hr" /><div className="sum total"><span>{confirmed?'Итого согласовано':resolved?'Итого по решению площадки':'Итого предложено'}</span><span>{rub(m.total)}</span></div></>}
      {d.service !== 'tow' && d.estimate?.hour != null && !proposed && <span className="note">{billingRule(d.billingStep)}</span>}
      <span className="note">
        {d.paymentMethod === 'cash' ? (d.service === 'tow' ? 'Оплата эвакуаторщику на месте. Сумму подтверждаете в приложении.' : 'Оплата мастеру на месте. Сумму подтверждаете в приложении.') : d.paymentMethod === 'online' ? (d.service === 'tow' ? 'Оплата через TrakSOS, исполнителю — после подтверждения.' : 'Оплата через TrakSOS, мастеру — после подтверждения.') : 'Оплата по счёту на компанию.'}
      </span>
      {d.result && <span className="pill">{orderResultLabel(d.service, d.result)}{d.resultNote ? ` · ${d.resultNote}` : ''}</span>}
    </div>
  );
}

/** Offer professional reference only during a real master's arrived/working order.
 * The API is the authoritative source of role access and available documents. */
function MasterTechbaseShortcut() {
  return <a className="master-techbase-shortcut" href="#/techbase/master"
    aria-label="ТехБаза мастера — схемы, диагностика и инструкции"
    title="Открыть профессиональную ТехБазу">
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none"
      stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 6.5c-2.7-1.7-5.6-2.1-9-1.3V19c3.4-.8 6.3-.4 9 1.3 2.7-1.7 5.6-2.1 9-1.3V5.2c-3.4-.8-6.3-.4-9 1.3Z"/>
      <path d="M12 6.5v13.8"/>
    </svg>
    <span>ТехБаза</span>
  </a>;
}
function PerformerActions({d,onDone,draft,onDraftChange,workSending,onSend}:{d:any;onDone:()=>void;draft:ScopedWorkDraft|null;onDraftChange:(fields:WorkResultFields)=>void;workSending:boolean;onSend:(fields:WorkResultFields)=>Promise<void>}) {
  const { me } = useMe();
  const { busy, run } = useAction();
  const isTow = d.service === 'tow';
  const current:WorkResultFields=draft??{extras:d.bill?.extras??[],result:d.result??'solved',note:d.resultNote??''};
  const {extras,result,note}=current;
  const setExtras=(value:WorkResultFields['extras'])=>onDraftChange({...current,extras:value});
  const setResult=(value:string)=>onDraftChange({...current,result:value});
  const setNote=(value:string)=>onDraftChange({...current,note:value});
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  const cleanExtras = extras.filter((x) => x.name.trim().length >= 2 && (x.amount ?? 0) > 0).map((x) => ({ name: x.name.trim(), amount: x.amount as number }));
  const bill = liveBill(d, now, cleanExtras);
  const setExtra = (i: number, v: Partial<{ name: string; amount: number | null }>) => setExtras(extras.map((x, j) => (j === i ? { ...x, ...v } : x)));
  const {invalidExtras,invalidNote}=validateWorkResultDraft(extras,result,note);
  const sendResult=()=>{
    if(busy||workSending||invalidExtras||invalidNote)return;
    void onSend(current);
  };
  const step = (action: string, text: string) => run(() => post(`/api/orders/${d.id}/step`, { action }), text).then((r) => r && onDone());
  // Never offer master-only links to tow drivers, clients, or before actual arrival.
  const techbaseEligible = d.you === 'performer' && me?.roles?.includes('master') &&
    d.service !== 'tow' && d.service !== 'consult' && ['arrived', 'working'].includes(d.status);

  if(d.unilateralClosure && ['pending_client','disputed'].includes(d.unilateralClosure.status))
    return <div className="card hi">
      <b>{d.unilateralClosure.status==='disputed'?'Клиент оспорил завершение · модерация':'Работа сдана · ожидаем клиента'}</b>
      <span className="note">Физическая работа зафиксирована. Вам не нужно повторно нажимать «Завершить»; расчёт не считается оплаченным. История и чат остаются доступны.</span>
    </div>;
  if (['completed', 'cancelled'].includes(d.status)) return null;
  return (
    <div className="stack">
      {d.consultFrom?.hint && <HintCheck d={d} onDone={onDone} />}

      {['accepted', 'en_route'].includes(d.status) && <LateButtons d={d} onDone={onDone} />}
      {['arrived', 'working', 'awaiting_confirmation'].includes(d.status) && <SiteFlags d={d} onDone={onDone} />}
      {d.service !== 'tow' && ['arrived', 'working', 'awaiting_confirmation'].includes(d.status) && <RecommendService order={d} onDone={onDone} />}
      {d.status === 'en_route' && <div className="card stack">
        <b>Подтверждение прибытия</b>
        <span className="note">Нажимайте только после фактического прибытия к согласованной точке. Сейчас отметка отправляется исполнителем вручную и не является GPS-подтверждением.</span>
        <span className="note">После отметки «На месте» может начаться учёт оплачиваемого времени по действующим условиям заявки. Если въезд через КПП затруднён, сообщите клиенту в чате до подтверждения.</span>
        <button className="btn" disabled={busy} onClick={() => step('arrive', 'Клиент получил вашу отметку о прибытии')}>Подтвердить: я на месте</button>
      </div>}
      {d.status === 'arrived' && <div className="master-arrival-tools">
        <button className="btn" disabled={busy} onClick={() => step('start_work', isTow ? 'Эвакуация началась' : 'Работа началась')}>{isTow ? 'Начать эвакуацию' : 'Начать работу'}</button>
        {techbaseEligible && <MasterTechbaseShortcut />}
      </div>}
      {d.status === 'working' && techbaseEligible && <div className="master-working-techbase"><MasterTechbaseShortcut /></div>}
      {techbaseEligible && <OrderTechBaseContext key={d.id} orderId={d.id}/>}

      {['working', 'awaiting_confirmation'].includes(d.status) && (
        <div className="card">
          <b>{d.status === 'awaiting_confirmation' ? 'Ждём подтверждения клиента' : isTow ? 'Завершить эвакуацию' : 'Закрыть выезд'}</b>
          <BillRows b={bill} />
          
          {bill.hour != null && <span className="note">Время идёт с «Я на месте» по цене часа {rub(bill.hour)}, о которой договорились до вызова, — его не изменить. {billingRule(bill.step)}</span>}
          <fieldset disabled={busy||workSending} style={{display:'contents',border:0,padding:0,margin:0,minWidth:0}}>
          <b style={{ fontSize: 14 }}>{isTow ? 'Дополнительные расходы' : 'Расходники и запчасти'}</b>
          {extras.map((x, i) => (
            <div key={i} className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
              <input className="field" placeholder={isTow ? 'Наименование расхода' : 'Что: предохранители, провод, блок…'} value={x.name} maxLength={60} onChange={(e) => setExtra(i, { name: e.target.value })} style={{ flex: 2 }} />
              <div style={{ flex: 1 }}><RubInput value={x.amount} onChange={(v) => setExtra(i, { amount: v })} /></div>
              <button type="button" className="btn ghost small" aria-label="Убрать строку" onClick={() => setExtras(extras.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          {extras.length < 10 && <div className="row" style={{ gap: 6 }}>
            {(isTow ? ['Расходники', 'Расходы по чеку'] : ['Расходники', 'Запчасть по чеку']).map((n) => <button key={n} type="button" className="pill" onClick={() => setExtras([...extras, { name: n, amount: null }])}>+ {n}</button>)}
          </div>}
          <div className="hr" />
          <div className="sum total"><span>{isTow ? 'Дополнительные расходы итого' : 'За работу итого'}</span><span>{rub(bill.total)}</span></div>
          <span className="note">Плюс выезд {rub(d.money.callOut)}{d.money.clientFee ? ' и сервисный сбор' : ''}. Клиент увидит каждую строку.</span>
          <div className="stack">
            {Object.entries(orderResultOptions(d.service)).map(([k, v]) => (
              <button key={k} type="button" className="opt" aria-pressed={result === k} onClick={() => setResult(k)}><b>{v}</b></button>
            ))}
          </div>
          <input className="field" placeholder={isTow ? 'Куда доставили машину или почему не удалось' : 'Что сделали — одной строкой'} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          {invalidExtras&&<p role="alert" className="note">Заполните название (от 2 символов) и положительную сумму каждой строки либо удалите лишнюю строку.</p>}
          {invalidNote&&<p role="alert" className="note">Укажите пояснение результата — не менее 10 символов.</p>}
          <button className="btn" disabled={busy||workSending||invalidExtras||invalidNote} onClick={sendResult}>
            {d.status === 'awaiting_confirmation' ? 'Исправить сумму' : 'Отправить клиенту'}
          </button>
          </fieldset>
        </div>
      )}

      {d.status==='awaiting_confirmation' && !d.unilateralClosure && !workSending && <EmergencyClose d={d} onDone={onDone} />}
      {['arrived', 'working', 'awaiting_confirmation'].includes(d.status) && <ClientRefuses d={d} onDone={onDone} />}
      {['accepted', 'en_route'].includes(d.status) && <OrderDropControl orderId={d.id} unavailable={busy}/>}
    </div>
  );
}

/** Мастер: клиент отказывается платить — сразу поддержка */
function ClientRefuses({ d, onDone }: { d: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <button className="btn ghost small" onClick={() => setOpen(true)}>Клиент отказывается платить</button>;
  return (
    <div className="card">
      <b>Клиент отказывается платить</b>
      <span className="note">Подключим поддержку: она свяжется с клиентом и разберёт по чату, фото и таймеру. Не спорьте на месте.</span>
      <textarea className="field" placeholder="Что случилось: уехал не заплатив, говорит, что не сделано…" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      <button className="btn bad" disabled={busy || reason.trim().length < 5} onClick={() =>
        run(() => post(`/api/orders/${d.id}/nonpayment`, { kind: 'client_refuses', reason }), 'Поддержка подключена').then((r) => { if (r) { setOpen(false); onDone(); } })}>Позвать поддержку</button>
      <button className="btn ghost small" onClick={() => setOpen(false)}>Отмена</button>
    </div>
  );
}

const PLACE: Record<string, string> = { parking: 'Парковка', yard: 'Стоянка', plant: 'Завод', road: 'Трасса' };
const PASS: Record<string, string> = { none: 'пропуск не нужен', onsite: 'пропуск на месте', ahead: 'пропуск заранее' };
const STATE: Record<string, string> = { loading: 'идёт погрузка', other_work: 'идут другие работы' };
const WHEN: Record<string, string> = { today: 'сегодня', tomorrow: 'завтра' };

/** Условия на месте одной строкой меток: где стоит, пропуск, кто встретит, что с машиной, когда */
function SitePills({ site }: { site: any }) {
  const items = [
    site.place && PLACE[site.place], site.place === 'plant' && site.pass && PASS[site.pass], site.meet && `встретит: ${site.meet}`,
    site.state && STATE[site.state], site.when && WHEN[site.when] && `${WHEN[site.when]}${site.time ? ` к ${site.time}` : ''}`,
    site.road?.highway && `трасса ${site.road.highway}`,
    site.road?.km != null && `км ${site.road.km}`,
    site.road?.direction && `направление: ${site.road.direction}`,
    site.road?.side === 'right' && 'по ходу справа',
    site.road?.side === 'left' && 'по ходу слева',
  ].filter(Boolean) as string[];
  if (!items.length) return <>—</>;
  return <span className="row" style={{ gap: 4 }}>{items.map((x) => <span key={x} className={`pill ${/погрузка|работы|заранее/.test(x) ? 'warn' : ''}`}>{x}</span>)}</span>;
}

/** Клиент: «Работа идёт» — таймер с начала работы, примерная сумма по часам, гарантия */
function WorkInProgress({ d }: { d: any }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const start = d.arrivedAt ?? d.workStartedAt;
  if (!start) return null;
  const waiting=!!d.waitStartedAt&&d.service!=='tow';
  const sec = Math.max(0, Math.floor((now - new Date(waiting?d.waitStartedAt:start).getTime()) / 1000));
  const clock = `${Math.floor(sec / 3600)}:${String(Math.floor(sec / 60) % 60).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  const b = liveBill(d, now, []);
  const due = d.money.callOut + b.time + b.wait;
  return (
    <div className="card flat" style={{ alignItems: 'center', textAlign: 'center' }}>
      <span className="label" style={{ color: 'var(--accent)' }} >{d.service === 'tow' ? (d.status === 'working' ? 'Эвакуация выполняется' : 'Эвакуатор на месте') : waiting?'Ожидание запчасти · работа на паузе':'Мастер на месте · время идёт'}</span>
      <div className="timer">{waiting||!b.waitMinutes?clock:dur(b.minutes)}</div>
      {(waiting||b.waitMinutes>0)&&<span className="note">Работа по предварительному расчёту: {dur(b.minutes)} · ожидание для расчёта: {b.waitMinutes} мин{waiting?' (текущий таймер показывает ожидание)':''}.</span>}
      {b.hour != null && <>
        <div style={{ fontFamily: 'var(--display)', fontWeight: 700, fontSize: 22 }}>{rub(due)}</div>
        <span className="note">{waiting?'Предварительный расчёт':'Сейчас к оплате'}: выезд {rub(d.money.callOut)} + работа {hrs(b.units, b.step)} × {rub(b.hour)}{b.waitMinutes>0 ? ` + ожидание ${rub(b.wait)}` : ''}. Расходники и запчасти добавляются отдельными строками; итог подтверждается отдельно.</span>
        <span className="note">{billingRule(d.billingStep)}</span>
      </>}
      {d.service !== 'tow' && <div className="banner good" style={{ textAlign: 'left' }}><span>Гарантия на работу — <b>14 дней</b>: та же поломка снова — повторный выезд бесплатно.</span></div>}
    </div>
  );
}

/** «Нужна запчасть, которой нет у мастера?» — мастер ждёт / уедет и вернётся / эвакуатор. Видят обе стороны. */
function PartPicker({ d, onDone, performer }: { d: any; onDone: () => void; performer?: boolean }) {
  const {me}=useMe();
  const { busy, run } = useAction();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!d.waitStartedAt) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [d.waitStartedAt]);
  const set = (mode: string, text: string) => run(() => post(`/api/orders/${d.id}/part`, { mode }), text).then((r) => { if (r) onDone(); return r; });
  const waitSec=d.waitStartedAt?Math.max(0,Math.floor((now-new Date(d.waitStartedAt).getTime())/1000)):0;
  const waitMin=d.waitStartedAt?Math.max(1,Math.round(waitSec/60)):0;
  const rate = d.waitRate;
  if (d.waitStartedAt) return (
    <div className="banner warn col">
      <b>Ожидание запчасти · {Math.floor(waitSec/60)} мин {waitSec%60} с</b>
      <span className="note">Для предварительного расчёта: {waitMin} мин текущего ожидания{d.waitMinutes ? ` + ${d.waitMinutes} мин ранее` : ''}. Минуты округляются до ближайшей целой, минимум одна минута.</span>
      <span className="note">{rate!=null?`Ставка ожидания: ${rub(rate)}/ч.`:'Ставка ожидания не задана; в текущей предварительной разбивке доплата за ожидание не рассчитана. Уточните итог перед подтверждением.'} Привезли не ту деталь — ожидание продолжается.</span>
      <button className="btn small" disabled={busy} onClick={() => set('resume', 'Работа продолжается')}>Запчасть на месте — продолжаем</button>
    </div>
  );
  return (
    <details className="card">
      <summary><b>Нужна запчасть, которой нет у мастера?</b></summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <button className="opt" disabled={busy} onClick={() => set('wait', 'Таймер переключён на ожидание')}><b>Мастер ждёт</b><small>Таймер переключится на ожидание. {rate!=null?`Ставка: ${rub(rate)}/ч.`:'Ставка ожидания не задана — уточните условия перед подтверждением.'} Дорогу за запчастью оплачивает тот, кто уехал.</small></button>
        <button className="opt" aria-pressed={d.partMode === 'return'} disabled={busy} onClick={() => set('return', 'План возвращения сохранён')}><b>Уедет и вернётся</b><small>Сохранить план возврата. Эта кнопка не закрывает текущую работу и не создаёт новый выезд: завершите работу и согласуйте следующий выезд отдельно.</small></button>
        <button className="opt" aria-pressed={d.partMode === 'tow'} disabled={busy} onClick={async () => { if (await set('tow', 'Мастер закроет работу с диагнозом') && !performer) { saveOrderPrefill(me?.id, { address: d.address ?? '' }); go('new/tow'); } }}><b>Эвакуатор</b><small>Мастер закроет работу с диагнозом — его увидит сервис. Эвакуатор — с этого же места.</small></button>
      </div>
    </details>
  );
}

// Мастер на заявке --------------------------------------------------------------

function PerformerTabs({ tab, setTab, full }: {
  tab: string; setTab: (t: 'order' | 'client' | 'finance' | 'chat' | 'history') => void; full: boolean
}) {
  const tabs = full
    ? [['order','Работа'],['client','Клиент и ТС'],['finance','Расчёт'],['chat','Чат'],['history','История']]
    : [['order','Заявка'],['client','Клиент и машина']];
  return (
    <div className={full ? 'performer-order-tabs' : 'grid2'} role="tablist"
      aria-label="Разделы заявки">
      {tabs.map(([key,label])=><button key={key} type="button" className="seg" role="tab"
        aria-selected={tab===key} aria-pressed={tab===key}
        onClick={()=>setTab(key as 'order'|'client'|'finance'|'chat'|'history')}>{label}</button>)}
    </div>
  );
}

function LateButtons({ d, onDone }: { d: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const [open, setOpen] = useState(false);
  if (!open) return <button className="btn ghost" onClick={() => setOpen(true)}>Опаздываю{d.lateMinutes ? ` · уже +${d.lateMinutes} мин` : ''}</button>;
  return (
    <div className="card">
      <b>На сколько задерживаетесь?</b>
      <div className="grid3">{[15, 30, 60].map((m) => (
        <button key={m} className="seg" disabled={busy} onClick={() => run(() => post(`/api/orders/${d.id}/late`, { minutes: m }), 'Клиент увидит новое время').then((r) => { if (r) { setOpen(false); onDone(); } })}>+{m < 60 ? `${m} мин` : '1 час'}</button>
      ))}</div>
      <span className="note">Клиент получит уведомление сразу. До 40 минут для грузовых не считается нарушением — если предупредили.</span>
    </div>
  );
}

const SITE_FLAGS: [string, string][] = [['waited', 'Ждал клиента'], ['client_left', 'Клиент отъехал'], ['loading', 'Работал во время погрузки'], ['gate', 'Долгий въезд, досмотр'], ['price_dispute', 'Спор о цене']];

function SiteFlags({ d, onDone }: { d: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const cur: string[] = d.siteFlags ?? [];
  const toggle = (f: string) => run(() => post(`/api/orders/${d.id}/site-flags`, { flags: cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f] })).then((r) => r && onDone());
  return (
    <div className="card">
      <b>Отметки на месте · по желанию</b>
      <div className="row">{SITE_FLAGS.map(([id, n]) => (
        <button key={id} className="chip" disabled={busy} aria-pressed={cur.includes(id)} onClick={() => toggle(id)}>{cur.includes(id) ? '✓ ' : ''}{n}</button>
      ))}</div>
      <span className="note">Ожидание и время на въезд оплачиваются по вашей ставке — укажите их в сумме. Отметки попадут в карточку клиента: другие исполнители будут знать заранее.</span>
    </div>
  );
}

function HintCheck({ d, onDone }: { d: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const h = d.consultFrom.hint;
  return (
    <div className="card flat">
      <span className="label">Подсказка с консультации{d.consultFrom.performer_name ? ` · ${d.consultFrom.performer_name}` : ''}</span>
      <b>Подозрение: {h.hints.join(', ').toLowerCase()}</b>
      <span className="note">{CONSULT_CONF[h.confidence]}{h.note ? ` · ${h.note}` : ''}</span>
      {d.hintCheck ? <span className="note" style={{ color: 'var(--good-fg)' }}>Вы отметили: {{ yes: 'подтвердилось', part: 'частично', no: 'не подтвердилось' }[d.hintCheck as 'yes']}. Это учтётся в точности подсказок — без штрафов.</span> : (
        <>
          <span className="note">На месте отметьте, совпало ли, — одним нажатием.</span>
          <div className="grid3">{([['yes', 'Подтвердилось'], ['part', 'Частично'], ['no', 'Нет']] as const).map(([k, n]) => (
            <button key={k} className="seg" style={{ fontSize: 13 }} disabled={busy} onClick={() => run(() => post(`/api/orders/${d.id}/hint-check`, { result: k }), 'Спасибо').then((r) => r && onDone())}>{n}</button>
          ))}</div>
        </>
      )}
    </div>
  );
}

/** Вкладка «Клиент и машина»: метки других исполнителей, история машины без сумм, уточнить машину, «не брать этого клиента» */
function ClientTab({ id, canEdit, historyOnly = false }: { id: string; canEdit: boolean; historyOnly?: boolean }) {
  const card = useLoad(() => get(`/api/orders/${id}/client-card`), [id]);
  const { busy, run } = useAction();
  const [fix, setFix] = useState(false);
  const [v, setV] = useState({ brand: '', model: '', year: '', axles: '' });
  if (!card.data) return <div className="stack"><Loading error={card.error}/>{card.error&&<button type="button" className="btn ghost small" onClick={()=>void card.reload()}>Повторить загрузку карточки клиента</button>}</div>;
  const c = card.data;
  const veh = c.vehicle;
  if(historyOnly) return <div className="stack trak-vehicle-history-panel">
    <h2>История автомобиля</h2>
    <VehiclePhotoLink brand={veh.brand} model={veh.model} year={veh.year} plate={veh.plate}
      href={`#/order/${id}/client`}/>
    <p className="note">Это справочная фотография модели, не снимок автомобиля клиента. Данные истории получены из реальных заявок TrakSos. Исполнителю суммы других работ недоступны.</p>
    <div className="card stack">
      <b>{[veh.brand,veh.model,veh.year].filter(Boolean).join(' ') || 'Автомобиль не указан'}</b>
      <span>{veh.plate || 'Госномер не заполнен'}</span>
      {veh.from==='order'&&<span className="note">Машина указана со слов клиента, не привязана к гаражу; история по ней пока недоступна.</span>}
    </div>
    <div className="card stack">
      <h3>История обслуживания · без сумм</h3>
      {c.history.length ? <ol className="tl">{c.history.map((h:any)=>
        <li key={h.id}><i className={h.mine?'now':'ok'}/><div>
          <b>{SERVICES[h.service]?.name??h.service}{h.mine?' · ваша работа':''}</b>
          <small>{fmtTime(h.created_at)}</small>
          {h.result_note&&<p className="note">{h.result_note}</p>}
          {h.consult_hint?.hints?.length>0&&<small>Из консультации: {h.consult_hint.hints.join(', ')}</small>}
        </div></li>
      )}</ol> : <p className="note">По этой машине пока нет записей о завершённых работах в TrakSos.</p>}
    </div>
    <a className="btn ghost" href={`#/order/${id}/client`}>К полной карточке клиента и ТС</a>
    <a className="btn ghost" href={`#/order/${id}`}>Вернуться к заявке</a>
  </div>;
  return (
    <div className="stack">
      <div className="card">
        <div className="between">
          <div><b>{c.client.company_name ?? c.client.name ?? 'Клиент'}</b>{c.client.company_inn && <div className="note">ИНН {c.client.company_inn}</div>}</div>
          <div style={{ textAlign: 'right' }}><b>{c.client.rating ? `★ ${c.client.rating.toFixed(1)}` : 'новый'}</b><div className="note">{c.stats.done ? `${c.stats.done} заявок · от ${c.stats.performers} исполн.` : 'первая заявка'}</div></div>
        </div>
        {c.marks.length > 0 ? <div className="row">{c.marks.map((m: any) => <span key={m.label} className={`pill ${m.tone}`}>{m.label} · {m.n}</span>)}</div>
          : <span className="note">Отметок от исполнителей пока нет.</span>}
        <span className="note">Метки — из отзывов и отметок на месте других мастеров и эвакуаторщиков. Суммы клиента не видны никому.</span>
      </div>

      <div className="card">
        <VehiclePhotoLink brand={veh.brand} model={veh.model} year={veh.year} plate={veh.plate}
          href={`#/order/${id}/vehicle`}/>
        <div className="between"><b>{[veh.brand, veh.model, veh.year].filter(Boolean).join(' ') || 'Машина не указана'}</b>{veh.plate && <span className="pill">{veh.plate}</span>}</div>
        <span className="note">{veh.fixed_at ? `Уточнено мастером ${veh.fixed_by_name ?? ''}` : veh.from === 'order' ? 'Со слов клиента, не из гаража' : 'Со слов клиента'}{veh.axles ? ` · осей: ${veh.axles}` : ''}</span>
        {canEdit && !fix && <button className="btn ghost small" onClick={() => { setV({ brand: veh.brand ?? '', model: veh.model ?? '', year: veh.year ? String(veh.year) : '', axles: veh.axles ? String(veh.axles) : '' }); setFix(true); }}>{veh.fixed_at ? 'Исправить ещё раз' : 'Проверить на месте · исправить'}</button>}
        {fix && (
          <div className="stack" style={{ gap: 8 }}>
            <VehicleFields value={{ brand: v.brand, model: v.model, year: v.year }} onChange={(x) => setV({ ...v, ...x })} />
            <span className="note">Осей у тягача</span>
            <div className="grid3">{['2', '3', '4'].map((a) => <button key={a} className="seg" aria-pressed={v.axles === a} onClick={() => setV({ ...v, axles: a })}>{a}</button>)}</div>
            <div className="grid2">
              <button className="btn ghost small" onClick={() => setFix(false)}>Отмена</button>
              <button className="btn small" disabled={busy || !v.brand} onClick={async () => {
                const r = await run(() => post(`/api/orders/${id}/vehicle`, { brand: v.brand, model: v.model || null, year: v.year ? Number(v.year) : null, axles: v.axles ? Number(v.axles) : null }), 'Карточка машины уточнена');
                if (r) { setFix(false); card.reload(); }
              }}>Сохранить</button>
            </div>
            <span className="note">Следующий мастер приедет подготовленным: нужные разъёмы, схемы, запчасти.</span>
          </div>
        )}
      </div>

      <span className="label">История машины · без сумм</span>
      {c.history.length ? (
        <ol className="tl">{c.history.map((h: any) => (
          <li key={h.id}><i className={h.mine ? 'now' : 'ok'} /><div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <b>{SERVICES[h.service]?.name ?? h.service}{h.mine ? ' · вы' : ''}</b>
            <small>{fmtTime(h.created_at)}{h.performer_name && !h.mine ? ` · ${h.performer_name}` : ''}</small>
            {h.consult_hint && <small>Подсказка: {h.consult_hint.hints.join(', ').toLowerCase()}</small>}
            {h.result_note && <small style={{ color: 'var(--fg)' }}>{h.result_note}</small>}
          </div></li>
        ))}</ol>
      ) : <span className="note">По этой машине ещё ничего не делали через TrakSOS.</span>}

      {canEdit && (
        <button className={`seg ${c.blocked ? '' : ''}`} aria-pressed={c.blocked} disabled={busy} onClick={async () => {
          if (await run(() => post(`/api/orders/${id}/block-client`, { on: !c.blocked }), c.blocked ? 'Заявки клиента снова будут приходить' : 'Заявки этого клиента вам больше не придут')) card.reload();
        }}>{c.blocked ? 'Заявки этого клиента вам не приходят · вернуть' : 'Не брать заявки этого клиента'}</button>
      )}
    </div>
  );
}

function ConfirmAmount({d,onDone,draft,setDraft,lock}:{d:any;onDone:()=>Promise<void>;draft:ConfirmationDraft;setDraft:(fn:(old:ConfirmationDraft)=>ConfirmationDraft)=>void;lock:{current:boolean}}) {
  const {busy:localBusy,run}=useAction();
  const busy=localBusy||draft.checking||!!draft.pending;
  const {mode,reasons,usePts,pts}=draft;
  const setMode=(mode:ConfirmMode)=>{if(!busy)setDraft(old=>({...old,mode}));};
  const reasonField=useRef<HTMLTextAreaElement>(null);
  const notDoneButton=useRef<HTMLButtonElement>(null);
  const extrasButton=useRef<HTMLButtonElement>(null);
  const returnFocus=useRef<ConfirmMode>(null);
  useEffect(()=>{
    if(mode==='extras'||mode==='not_done')reasonField.current?.focus();
    else if(mode==='menu'&&returnFocus.current){(returnFocus.current==='extras'?extrasButton:notDoneButton).current?.focus();returnFocus.current=null;}
  },[mode]);
  const reason=mode==='extras'||mode==='not_done'?reasons[mode]:'';
  const setReason=(value:string)=>{if(mode==='extras'||mode==='not_done')setDraft(old=>({...old,reasons:{...old.reasons,[mode]:value}}));};
  const b = d.bill;
  // Баллы — по желанию: галочка и сколько списать (не больше половины сбора и остатка)
  const pmax: number = d.points?.max ?? 0;
  useEffect(()=>{if(!draft.initialized)setDraft(old=>old.initialized?old:{...old,initialized:true,pts:pmax||null});},[pmax,draft.initialized,setDraft]);
  const spend=appliedPoints(usePts,pts,pmax);
  const send=async(path:string,body:any,ok:string)=>{
    if(lock.current||busy)return;
    lock.current=true;setDraft(old=>({...old,pending:path,checking:true}));
    try{
      const result=await run(()=>post('/api/orders/'+d.id+'/'+path,body),ok);
      if(result!==undefined)setDraft(old=>({...old,pending:''}));
      await onDone();
    }finally{lock.current=false;setDraft(old=>({...old,checking:false}));}
  };
  const verify=async()=>{
    if(lock.current||!draft.pending||draft.checking)return;
    lock.current=true;setDraft(old=>({...old,checking:true}));
    try{
      const latest=await get('/api/orders/'+encodeURIComponent(d.id));
      if(orderDecisionReadback(latest,d.id)){setDraft(old=>({...old,pending:''}));await onDone();}
    }catch{/* No verified order read: keep the decision locked. */}
    finally{lock.current=false;setDraft(old=>({...old,checking:false}));}
  };
  return (
    <div className="card hi">
      <b>Предложено к согласованию: {rub(d.money.total)}</b>
      <span className="note">Разбивка — в карточке «Сумма» выше.</span>
      <span className="note">{d.service === 'tow' ? 'Выезд — по согласованной цене. Если эвакуация выполнена, можно оспорить дополнительные строки расчёта.' : 'Выезд и время — по цене, о которой договорились до вызова. Оспорить можно только расходники и запчасти — и только если работа сделана.'} {d.paymentMethod === 'cash' ? (d.service === 'tow' ? 'После подтверждения суммы оплатите эвакуаторщику.' : 'После подтверждения суммы оплатите мастеру.') : ''}</span>
      {draft.pending&&<div className="stack" role="status"><span>{draft.checking?'Проверяем состояние заявки…':'Результат действия не подтверждён. Не отправляйте другое решение до сверки.'}</span>{!draft.checking&&!localBusy&&<button type="button" className="btn ghost small" onClick={()=>void verify()}>Обновить состояние заявки</button>}</div>}
      {(mode === null || mode==='refuse') && pmax > 0 && (
        <div className="card flat" style={{ gap: 6 }}>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}><input type="checkbox" checked={usePts} disabled={busy} onChange={(e) => setDraft(old=>({...old,usePts:e.target.checked}))} style={{ marginTop: 3 }} />
            <span>Списать баллы — у вас {Math.round(d.points.balance / 100).toLocaleString('ru-RU')}, можно до {Math.round(pmax / 100).toLocaleString('ru-RU')}</span></label>
          {usePts && <Field label="Сколько баллов" hint={`Не больше половины сервисного сбора — ${Math.round(pmax / 100)}`}><input className="field" inputMode="numeric" disabled={busy} value={pts==null?'':String(pts/100)} onChange={e=>{const value=e.target.value.replace(/\D/g,'');setDraft(old=>({...old,pts:value?Math.min(Number(value)*100,pmax):null}));}}/></Field>}
        </div>
      )}
      {mode === null && <>
        <button className="btn good" disabled={busy} onClick={() => send('confirm', { total: d.money.total, points: spend }, 'Сумма подтверждена')}>Подтверждаю {rub(d.money.total - spend)}{spend ? ' с баллами' : ''}</button>
        <button className="btn ghost" disabled={busy} onClick={() => setMode('menu')}>Не согласен</button>
      </>}
      {mode === 'menu' && <div className="stack">
        {b?.extras?.length > 0 && <button className="opt" disabled={busy} ref={extrasButton} onClick={() => setMode('extras')}><b>{d.service === 'tow' ? 'Не согласен с дополнительными расходами' : 'Не согласен с расходниками'}</b><small>{d.service === 'tow' ? 'Эвакуация выполнена, но дополнительные строки расчёта неверны. Исполнитель сможет их исправить.' : 'Работа сделана, но строки за материалы и запчасти — не те. Мастер исправит их, время не пересчитывается.'}</small></button>}
        <button className="opt" disabled={busy} ref={notDoneButton} onClick={() => setMode('not_done')}><b>{d.service === 'tow' ? 'Эвакуация не выполнена' : 'Работа не выполнена'}</b><small>{d.service === 'tow' ? 'Машина не доставлена или доставлена не туда. Подключим поддержку — разберёмся по чату и фото.' : 'Поломка осталась или сделано не то. Подключим поддержку — разберёмся по чату и фото.'}</small></button>
        <button className="opt" disabled={busy} onClick={() => setMode('refuse')}><b>Не буду платить</b><small>Без причины</small></button>
        <button className="btn ghost small" disabled={busy} onClick={() => setMode(null)}>Назад</button>
      </div>}
      {(mode === 'extras' || mode === 'not_done') && <>
        <textarea ref={reasonField} aria-label="Причина несогласия" disabled={busy} className="field" placeholder={mode === 'extras' ? 'Какая строка не так и почему' : (d.service === 'tow' ? 'Почему эвакуация не выполнена или куда доставили машину' : 'Что не сделано: поломка осталась, сделали не то…')} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        <button className="btn bad" disabled={busy || reason.trim().length < 5} onClick={() => mode === 'extras'
          ? send('dispute', { reason }, d.service === 'tow' ? 'Исполнитель получил ваше сообщение' : 'Мастер получил ваше сообщение')
          : send('nonpayment', { kind: 'not_done', reason }, 'Поддержка подключена')}>{mode === 'extras' ? (d.service === 'tow' ? 'Отправить исполнителю' : 'Отправить мастеру') : 'Позвать поддержку'}</button>
        <button className="btn ghost small" disabled={busy} onClick={() => {returnFocus.current=mode;setMode('menu');}}>Назад</button>
      </>}
      {mode === 'refuse' && <div className="banner warn col">
        <b>Вы приняли оферту при входе</b>
        <span className="note">По <a href="#/offer/client" target="_blank" rel="noreferrer">оферте</a> выезд и время работы по согласованной цене оплачиваются, если работа выполнена. Отказ платить за выполненную работу — нарушение договора: долг могут взыскать по закону, а аккаунт — заблокировать до оплаты.</span>
        <span className="note">{d.service === 'tow' ? 'Если эвакуация не выполнена — выберите «Эвакуация не выполнена» и укажите причину.' : 'Если работа не сделана — выберите «Работа не выполнена» и укажите причину.'}</span>
        <button className="btn" disabled={busy} onClick={() => setMode('not_done')} >{d.service === 'tow' ? 'Эвакуация не выполнена — указать причину' : 'Работа не выполнена — указать причину'}</button>
        <button className="btn good" disabled={busy} onClick={() => send('confirm', { total: d.money.total, points: spend }, 'Сумма подтверждена')}>Подтвердить {rub(d.money.total - spend)}{spend?' с баллами ('+rub(spend)+')':''}</button>
        <button className="btn bad small" disabled={busy} onClick={() => send('nonpayment', { kind: 'refuse' }, 'Поддержка подключена')}>Всё равно отказываюсь — позвать поддержку</button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={()=>setMode('menu')}>Назад</button>
      </div>}
    </div>
  );
}


/** A physical handover, not a customer approval or a payment operation. */
function EmergencyClose({d,onDone}:{d:any;onDone:()=>void}) {
  const [open,setOpen]=useState(false);
  const [reason,setReason]=useState('client_offline');
  const [note,setNote]=useState('');
  const [finished,setFinished]=useState(false);
  const [requestKey]=useState(()=> 'emergency-'+String(Date.now())+'-'+Math.random().toString(36).slice(2,12));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const submit=async()=>{
    if(busy)return;
    setBusy(true);setError('');
    try{
      await post('/api/orders/'+d.id+'/emergency-close',{
        requestKey,reason,note:note.trim(),workFinished:finished});
      setOpen(false);onDone();
    }catch(e:any){
      setError(e?.status===0
        ? 'Связь потеряна. Неизвестно, дошёл ли запрос. Мастер ещё не освобождён: повторите отправку или обновите заявку при восстановлении сети.'
        : (e?.message||'Не удалось передать завершение.'));
    }finally{setBusy(false);}
  };
  return <section className="card flat" aria-label="Аварийное завершение">
    {!open?<button type="button" className="btn ghost" onClick={()=>setOpen(true)}>
      Нет связи с клиентом · аварийное завершение
    </button>:<>
      <b>Работа сделана, но клиент недоступен?</b>
      <span className="note">Этот путь освободит ваш рабочий статус только после ответа сервера. Клиенту отправим запрос согласия, сумма останется на проверке. Это не подтверждение оплаты.</span>
      <Field label="Причина">
        <select className="field" value={reason} onChange={e=>setReason(e.target.value)}>
          <option value="client_offline">Нет интернета у клиента</option>
          <option value="client_unreachable">Клиент не отвечает</option>
          <option value="client_absent">Клиент отсутствует на месте</option>
          <option value="other">Другая объективная причина</option>
        </select>
      </Field>
      <Field label="Пояснение">
        <textarea className="field" rows={3} maxLength={1500} value={note}
          onChange={e=>setNote(e.target.value)} placeholder="Что выполнено, почему не удаётся получить подтверждение…"/>
      </Field>
      <label className="note" style={{display:'flex',gap:9,alignItems:'flex-start'}}>
        <input type="checkbox" checked={finished} onChange={e=>setFinished(e.target.checked)}/>
        <span>Подтверждаю, что физическая работа завершена, а расчёт уже отправлен.</span>
      </label>
      {error&&<p className="err" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="btn" disabled={busy||!finished||note.trim().length<10}
          onClick={submit}>{busy?'Отправляем…':'Передать на подтверждение без связи'}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={()=>setOpen(false)}>Назад</button>
      </div>
    </>}
  </section>;
}

function EmergencyClientResponse({d,onDone,draft,setDraft,lock}:{d:any;onDone:()=>Promise<void>;draft:EmergencyDraft;setDraft:(fn:(old:EmergencyDraft)=>EmergencyDraft)=>void;lock:{current:boolean}}) {
  const {reason,open,error,pending}=draft;
  const busy=pending||draft.checking;
  const field=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(open&&!busy)field.current?.focus();},[open]);
  const setReason=(reason:string)=>setDraft(old=>({...old,reason}));
  const setOpen=(open:boolean)=>{if(!busy)setDraft(old=>({...old,open}));};
  const answer=async(agree:boolean)=>{
    if(busy||lock.current)return;
    lock.current=true;setDraft(old=>({...old,pending:true,checking:true,error:''}));
    try{
      if(agree)await post('/api/orders/'+d.id+'/confirm',{total:d.unilateralClosure.quoteTotal,points:0});
      else await post('/api/orders/'+d.id+'/emergency-dispute',{reason:reason.trim()});
      setDraft(old=>({...old,pending:false,reason:'',open:false}));await onDone();
    }catch(e:any){setDraft(old=>({...old,error:e?.message||'Ответ не подтверждён. Сначала обновите заявку.'}));await onDone();}
    finally{lock.current=false;setDraft(old=>({...old,checking:false}));}
  };
  const verify=async()=>{
    if(lock.current||!pending||draft.checking)return;
    lock.current=true;setDraft(old=>({...old,checking:true}));
    try{
      const latest=await get('/api/orders/'+encodeURIComponent(d.id));
      if(orderDecisionReadback(latest,d.id)){setDraft(old=>({...old,pending:false,error:''}));await onDone();}
    }catch{/* No verified order read: keep the decision locked. */}
    finally{lock.current=false;setDraft(old=>({...old,checking:false}));}
  };
  const c=d.unilateralClosure;
  if(!c)return null;
  return <section className="card hi" aria-label="Подтверждение аварийного завершения">
    <b>{c.status==='disputed'?'Спор передан модератору':'Исполнитель сообщил о завершении без вашего ответа'}</b>
    <span className="note">Ваша заявка №{d.number}: исполнитель утверждает, что закончил работу. Причина: {c.note}</span>
    <div className="sum total"><span>Представлено на подтверждение</span><b>{rub(c.quoteTotal)}</b></div>
    <span className="note">Это заявленная сумма, а не подтверждение списания или выплаты. Вы можете вернуться к вопросу при восстановлении связи.</span>
    {pending&&<div className="stack" role="status"><span>{draft.checking?'Проверяем результат ответа…':'Результат ответа не подтверждён. Сначала обновите состояние заявки.'}</span>{!draft.checking&&<button type="button" className="btn ghost small" onClick={()=>void verify()}>Обновить состояние заявки</button>}</div>}
    {c.status==='pending_client'&&d.you==='client'&&<>
      {!d.unilateralCanApprove&&<span className="note">
        Подтвердить окончательную сумму может только владелец автопарка.
        Как участник обращения вы можете сообщить о несогласии с результатом.
      </span>}
      {!open?<div className="row">
        {d.unilateralCanApprove && <button type="button" className="btn good" disabled={busy} onClick={()=>answer(true)}>
          Да, работа выполнена, подтверждаю сумму
        </button>}
        <button type="button" className="btn ghost" disabled={busy} onClick={()=>setOpen(true)}>Нет, не согласен</button>
      </div>:<>
        <Field label="Причина несогласия">
          <textarea ref={field} className="field" rows={3} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}
            maxLength={1500} placeholder="Что не сделано или какая сумма неверна?"/>
        </Field>
        <div className="row">
          <button type="button" className="btn bad" disabled={busy||reason.trim().length<10}
            onClick={()=>answer(false)}>Передать на модерацию</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={()=>setOpen(false)}>Назад</button>
        </div>
      </>}
    </>}
    {c.status==='disputed'&&<span className="pill">Разбираемся · средства не выплачены</span>}
    {error&&<p className="err" role="alert">{error}</p>}
  </section>;
}

// Консультация ---------------------------------------------------------------

/** Клиент: мастер на связи, что дальше; выезды, вызванные после консультации */
function ConsultClient({ d }: { d: any }) {
  const back = d.consultBack;
  const st = d.status;
  if (st === 'searching' || st === 'cancelled' || st === 'no_performer') return null;
  return (
    <div className="card">
      <div className="between">
        <b>{st === 'completed' ? 'Консультация завершена' : st === 'awaiting_confirmation' ? 'Мастер закончил разговор' : 'Мастер на связи'}</b>
        <span className={`pill ${st === 'accepted' ? 'good' : ''}`}>{st === 'accepted' ? 'на связи' : st === 'completed' ? 'в архиве' : 'ждёт вас'}</span>
      </div>
      {st === 'accepted' && <span className="note">Мастер позвонит через TrakSOS или напишет в чат ниже. Номера скрыты с обеих сторон. Опишите, что видите, пришлите фото, если попросит.</span>}
      {d.consultHint && (
        <div className="card flat" style={{ gap: 4 }}>
          <span className="label">Мнение мастера по телефону</span>
          <b>Подозрение: {d.consultHint.hints.join(', ').toLowerCase()}</b>
          <span className="note">{CONSULT_CONF[d.consultHint.confidence]}{d.consultHint.note ? ` · ${d.consultHint.note}` : ''}. Это предварительно, не диагностика. Если поедет мастер, он увидит эту подсказку.</span>
        </div>
      )}
      {d.followUps?.length > 0 && d.followUps.map((f: any) => (
        <a key={f.id} className="linkrow" href={`#/order/${f.id}`}><span><b>Выезд №{f.number} · {SERVICES[f.service]?.name}</b><small>{STATUS[f.status]?.name}</small></span><span aria-hidden="true">›</span></a>
      ))}
      {st !== 'completed' || (d.completedAt && Date.now() - new Date(d.completedAt).getTime() < (back?.backHours ?? 48) * 3600_000) ? (
        <button className="btn ghost" onClick={() => go(`new/electric?from=${d.id}`)}>Нужен выезд{back && !d.followUps?.length && st !== 'accepted' ? ` · скидка ${rub(back.backDiscount)}` : ''}</button>
      ) : null}
    </div>
  );
}

/** Клиент: «Вопрос решён» — или выезд */
function ConsultConfirm({ d, onDone }: { d: any; onDone: () => void }) {
  const { busy, run } = useAction();
  return (
    <div className="card hi">
      <b>Вопрос решён?</b>
      <span className="note">Подтвердите консультацию — {rub(d.money.total)}. Если без выезда не обойтись, вызовите мастера: подсказка перейдёт к нему, а вам скидка {rub(d.consultBack?.backDiscount ?? 0)}.</span>
      <button className="btn good" disabled={busy} onClick={() =>
        run(() => post(`/api/orders/${d.id}/confirm`, { total: d.money.total }), 'Спасибо! Консультация закрыта').then((r) => r && onDone())}>Вопрос решён · {rub(d.money.total)}</button>
      <button className="btn ghost" onClick={() => go(`new/electric?from=${d.id}`)}>Нужен выезд</button>
      <a className="btn ghost" href={`#/support/new?order=${d.id}`}>Помощи не было — в поддержку</a>
      <span className="note">Не нажмёте — консультация закроется сама через сутки.</span>
    </div>
  );
}

/** Мастер: подсказка следующему мастеру — 10 секунд — и закрыть консультацию */
function ConsultFinish({ d, onDone }: { d: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const [hints, setHints] = useState<string[]>(d.consultHint?.hints ?? []);
  const [conf, setConf] = useState<string>(d.consultHint?.confidence ?? 'likely');
  const [note, setNote] = useState(d.consultHint?.note ?? '');
  if (['completed', 'cancelled'].includes(d.status)) return d.consultHint ? <ConsultHintCard from={{ hint: d.consultHint }} title="Ваша подсказка" /> : null;
  const toggle = (h: string) => setHints(hints.includes(h) ? hints.filter((x) => x !== h) : hints.length >= 3 ? hints : [...hints, h]);
  return (
    <div className="stack">
      <div className="card hi">
        <span className="label" style={{ color: 'var(--accent)' }}>Консультация по телефону · без выезда</span>
        <span className="note">Свяжитесь с клиентом через чат ниже. Когда разговор окончен — отметьте, что подозреваете. Подсказка перейдёт мастеру, если клиент вызовет выезд.</span>
      </div>
      <div className="card">
        <b>{d.status === 'awaiting_confirmation' ? 'Подсказка отправлена — ждём клиента' : 'Что подозреваете'}</b>
        <div className="row">{CONSULT_HINTS.map((h) => (
          <button key={h} type="button" className="chip" aria-pressed={hints.includes(h)} onClick={() => toggle(h)}>{hints.includes(h) ? '✓ ' : ''}{h}</button>
        ))}</div>
        <span className="note">До трёх вариантов. Чем меньше отмечено, тем больше весит попадание.</span>
        <b style={{ fontSize: 14 }}>Насколько уверены</b>
        <div className="grid3">{Object.entries(CONSULT_CONF).map(([k, v]) => (
          <button key={k} type="button" className="seg" style={{ fontSize: 13 }} aria-pressed={conf === k} onClick={() => setConf(k)}>{v}</button>
        ))}</div>
        <input className="field" placeholder="Одной строкой, если есть что добавить" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        <button className="btn" disabled={busy || !hints.length} onClick={() =>
          run(() => post(`/api/orders/${d.id}/consult-finish`, { hints, confidence: conf, note: note || undefined }), 'Консультация завершена — вы снова свободны').then((r) => r && onDone())}>
          {d.status === 'awaiting_confirmation' ? 'Исправить подсказку' : 'Завершить консультацию'}</button>
        {!hints.length && <span className="note">Нужна хотя бы одна галочка — без неё консультацию не закрыть. Ошибка в подсказке не штрафуется.</span>}
      </div>
      {d.status === 'accepted' && <OrderDropControl orderId={d.id} consult unavailable={busy}/>}
    </div>
  );
}

function ConsultHintCard({ from, title }: { from: any; title?: string }) {
  return (
    <div className="card flat" style={{ gap: 4 }}>
      <span className="label">{title ?? `Подсказка по телефону${from.performer_name ? ` · ${from.performer_name}` : ''}`}</span>
      <b>Подозрение: {from.hint.hints.join(', ').toLowerCase()}</b>
      <span className="note">{CONSULT_CONF[from.hint.confidence]}{from.hint.note ? ` · ${from.hint.note}` : ''}{title ? '' : '. Это предварительно — проверьте на месте.'}</span>
    </div>
  );
}

function useSearchRetry(id: string, events: unknown, onDone: (confirmed: boolean)=>void) {
  const session=getSessionEpoch();
  const identityKey=JSON.stringify([id,session]);
  const [mode,setMode]=useState<'ready'|'sending'|'checking'|'uncertain'>('ready');
  const [notice,setNotice]=useState('');
  const pending=useRef(false);
  const started=useRef<number|null>(null);
  const identity=useRef(identityKey);
  identity.current=identityKey;
  useEffect(()=>{
    pending.current=false;started.current=null;setMode('ready');setNotice('');
  },[identityKey]);
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const current=()=>mounted.current&&identity.current===identityKey&&session===getSessionEpoch();
  const path='/api/orders/'+encodeURIComponent(id);
  async function check() {
    try {
      const fresh=await get(path);
      if(!current())return;
      const result=retryReadback(fresh,id,started.current);
      if(result==='retried'){
        setMode('ready');setNotice('');onDone(true);
      }else if(result==='changed'){
        // A different order stage is real, but does not prove that our POST ran.
        setMode('ready');setNotice('');onDone(false);
      }else{
        setMode('uncertain');setNotice('Повторный поиск пока не подтверждён. Проверьте статус этой же заявки: новый поиск не запустится.');
      }
    }catch{
      if(current()){setMode('uncertain');setNotice('Не удалось проверить статус. Когда связь восстановится, проверьте его ещё раз.');}
    }
  }
  async function act() {
    if(pending.current||!current())return;
    if(!navigator.onLine){setNotice('Нет связи. Подключитесь к интернету и попробуйте снова.');return;}
    pending.current=true;
    setNotice('');
    const checking=mode==='uncertain';
    setMode(checking?'checking':'sending');
    try{
      if(checking){await check();return;}
      started.current=retryEventCount(events);
      try{
        const result=await post(path+'/retry');
        if(!current())return;
        const outcome=retryReadback(result,id,started.current);
        if(outcome==='uncertain'){setMode('checking');await check();return;}
        setMode('ready');onDone(outcome==='retried');
      }catch(error){
        if(!current())return;
        if(error instanceof ApiError&&[400,401,403,404,422].includes(error.status)){
          setMode('ready');setNotice(error.message);return;
        }
        setMode('checking');
        await check();
      }
    }finally{if(current())pending.current=false;}
  }
  return {mode,notice,act};
}
function Retry({ id, reason, retried, control }: {
  id: string; reason?: string; retried: boolean; control: ReturnType<typeof useSearchRetry>;
}) {
  const {mode,notice,act}=control;
  const messages: Record<string, [string, string]> = {
    not_connected: [
      'По этому направлению пока нет партнёров',
      'Мы расширяем сеть TrakSOS и работаем над подключением специалистов по этой услуге.'
    ],
    temporarily_unavailable: [
      'Сейчас нет доступных специалистов',
      'Подходящие партнёры есть, но сейчас не могут принять вызов.'
    ],
    no_response: [
      'Пока никто не откликнулся',
      'Поиск завершён без подтверждённого исполнителя.'
    ],
    offers_withdrawn: [
      'Сейчас нет действующих предложений',
      'Специалист откликнулся, но его предложение больше не действует. Вы можете повторить поиск.'
    ],
    unknown: [
      'Пока не удалось найти исполнителя',
      'Поиск завершён. Мы не можем достоверно определить причину отсутствия откликов.'
    ]
  };
  const [heading, description] = messages[reason ?? 'unknown'] ?? messages.unknown;
  return (
    <section className="traksos-no-performer" aria-label="Результат поиска исполнителя" aria-live="polite">
      <div className="traksos-no-performer-copy">
        <span className="traksos-no-performer-eyebrow">TrakSOS · поиск завершён</span>
        <h2>{heading}</h2>
        {retried&&<p role="status">Проверили ещё раз: {heading.toLowerCase()}. Можно выбрать другой вариант помощи.</p>}
        <p>{description}</p>
        {notice&&<p role="status">{notice}</p>}
        <div className="traksos-no-performer-actions">
          {reason==='not_connected'&&mode==='ready'&&
            <a className="btn" href={`#/support/new?order=${encodeURIComponent(id)}`}>Поддержка по этой заявке</a>}
          <button type="button" className={reason==='not_connected'&&mode==='ready'?'btn ghost':'btn'}
            disabled={mode==='sending'||mode==='checking'} onClick={()=>void act()}>
            {mode==='uncertain'?'Проверить статус':mode==='checking'?'Проверяем статус…':mode==='sending'?'Повторяем поиск…':'Искать ещё раз'}
          </button>
          <a className="btn ghost" href="#/sos">Другая помощь</a>
          {(reason!=='not_connected'||mode!=='ready')&&
            <a className="btn ghost" href={`#/support/new?order=${encodeURIComponent(id)}`}>Поддержка по этой заявке</a>}
        </div>
      </div>
      <div className="traksos-no-performer-art" aria-hidden="true">
        <img src={APPROVED_VISUALS.noPerformerSearch} alt="" loading="lazy"
          width="480" height="384" decoding="async"/>
      </div>
    </section>
  );
}

function Review({ id, you }: { id: string; you: string }) {
  const { busy, run } = useAction();
  const pricing = useLoad(() => get('/api/pricing'), []);
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [text, setText] = useState('');
  const rv = useLoad(() => (you === 'admin' || you === 'candidate' ? Promise.resolve(null) : get(`/api/orders/${id}/reviews`)), [id]);
  const [checking,setChecking]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  const [reviewMessage,setReviewMessage]=useState('');
  const reviewLock=useRef(false);
  const contestButton=useRef<HTMLButtonElement>(null);
  const contestField=useRef<HTMLTextAreaElement>(null);
  const returnContest=useRef(false);
  const [contest, setContest] = useState(false);
  const [why, setWhy] = useState('');
  useEffect(()=>{if(contest)contestField.current?.focus();else if(returnContest.current){contestButton.current?.focus();returnContest.current=false;}},[contest]);
  const checkReview=async()=>{
    setChecking(true);
    try{
      const data=await get('/api/orders/'+id+'/reviews');
      if(!data||typeof data!=='object'||!('mine' in data))throw Error('Ответ не подтверждён');
      rv.setData(data);setUncertain(false);if(rv.error)await rv.reload();
      setReviewMessage(data.mine?'Отзыв сохранён.':'Сохранённый отзыв не найден. Проверьте текст перед новой отправкой.');
    }catch{setUncertain(true);setReviewMessage('Не удалось проверить сохранение отзыва. Повторите только проверку.');}
    finally{setChecking(false);}
  };
  if (you === 'admin' || you === 'candidate') return null;
  if(!rv.data)return <section className="card stack"><Loading error={rv.error}/>{rv.error&&<button type="button" className="btn ghost small" onClick={()=>void rv.reload()}>Повторить загрузку отзывов</button>}</section>;
  const all: string[] = pricing.data?.reviewTags?.[you === 'performer' ? 'aboutClient' : 'aboutPerformer'] ?? [];
  const w = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');
  if (rv.data?.mine) return (
    <div className="card">
      <span className="note">Ваш отзыв: {'★'.repeat(rv.data.mine.stars)}{rv.data.mine.text ? ` — «${rv.data.mine.text}»` : ''} · вес {w(rv.data.mine.weight)}</span>
      {rv.data.aboutMe ? (
        <div className="stack" style={{ gap: 6 }}>
          <div className="between"><b>{you === 'performer' ? 'Клиент оценил вас' : 'Мастер оценил вас'}: ★ {rv.data.aboutMe.stars}</b><span className="note">вес отзыва {w(rv.data.aboutMe.weight)}</span></div>
          {rv.data.aboutMe.tags?.length > 0 && <div className="row">{rv.data.aboutMe.tags.map((t: string) => <span key={t} className="pill">{t}</span>)}</div>}
          {rv.data.aboutMe.text && <span>«{rv.data.aboutMe.text}»</span>}
          {rv.data.aboutMe.disputed ? <span className="note">Оспорен — до решения модератора в рейтинг не идёт.</span> : contest ? (
            <div className="stack">
              <label className="stack">Почему отзыв несправедлив<textarea ref={contestField} className="field" maxLength={CONTEST_TEXT_MAX} disabled={busy} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
              <span className="note">{why.length}/{CONTEST_TEXT_MAX} символов</span>
              <button className="btn small" disabled={busy || !validOrderFeedback(why,CONTEST_TEXT_MAX)} onClick={async () => { if (await run(() => post(`/api/reviews/${rv.data.aboutMe.id}/contest`, { text: why }), 'Отправлено модератору')) { setContest(false); rv.reload(); } }}>Отправить модератору</button>
              <button type="button" className="btn ghost small" disabled={busy} onClick={()=>{returnContest.current=true;setContest(false);}}>Отмена</button>
            </div>
          ) : <button ref={contestButton} className="btn ghost small" onClick={() => setContest(true)}>Оспорить отзыв</button>}
        </div>
      ) : <span className="note">{you === 'performer' ? 'Клиент' : 'Мастер'} ещё не оставил отзыв о вас.</span>}
    </div>
  );
  return (
    <div className="card">
      <b>{you === 'performer' ? 'Как прошло с клиентом?' : 'Как отработал мастер?'}</b>
      <div className="stars">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} из 5`} aria-pressed={stars === n} onClick={() => setStars(n)}>{stars>=n?'★':'☆'}</button>)}
      </div>
      {stars>0&&<span className="note" role="status">Выбрано: {stars} из 5</span>}
      <div className="row">{all.map((t) => (
        <button key={t} className="chip" aria-pressed={tags.includes(t)} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>
      ))}</div>
      <textarea className="field" placeholder="Пара слов · по желанию" value={text} onChange={(e) => setText(e.target.value)} />
      {rv.data && <div className="banner col"><span className="note">Вес вашего отзыва — <b>{w(rv.data.weight)}</b>: он зависит от вашего рейтинга{rv.data.myRating ? ` (★ ${rv.data.myRating.toFixed(1)})` : ''}: чем выше ваш рейтинг, тем больше весит отзыв. Пока у вас меньше трёх оценок, вес небольшой — так защищаемся от накруток.</span></div>}

      {reviewMessage&&<p role="status">{reviewMessage}</p>}
      {uncertain&&<button type="button" className="btn ghost small" disabled={checking||busy} onClick={()=>void checkReview()}>Проверить сохранённый отзыв</button>}
      {rv.error&&<button type="button" className="btn ghost small" disabled={checking||busy} onClick={()=>void checkReview()}>Повторить чтение отзыва</button>}
      <button className="btn" disabled={busy || checking || uncertain || !rv.data || !!rv.error || !stars} onClick={async () => {
        if(reviewLock.current)return;
        reviewLock.current=true;setUncertain(true);
        try{
          await run(() => post('/api/orders/'+id+'/review', { stars, tags, text: text || undefined }), 'Спасибо за отзыв');
          await checkReview();
        }finally{reviewLock.current=false;}
      }}>{checking?'Проверяем отзыв…':'Оставить отзыв'}</button>
    </div>
  );
}

/** Сверка работ: сделали не то или больше, чем указал мастер — спор с модератором */
function WorksCheck({id,number}:{id:string;number:number}) {
  const {busy,run}=useAction();
  const [open,setOpen]=useState(false);
  const [text,setText]=useState('');
  const [sent,setSent]=useState<string|null>(null);
  const [uncertain,setUncertain]=useState(false);
  const lock=useRef(false);
  const existing=useLoad(async()=>({ticket:await readOpenOrderTicket(id,number,page=>get('/api/support/page?'+new URLSearchParams({status:'open',page:String(page),q:String(number),overdue:'0'})))}),[id,number]);
  const ticket=existing.data?.ticket;
  if(ticket||sent)return <a className="banner warn" href={'#/support/'+encodeURIComponent(ticket?.id??sent!)} style={{textDecoration:'none',color:'inherit'}}><span>{ticket&&ticket.topic!=='Спор о работах'?'По заявке уже есть открытое обращение в поддержку.':'Спор по работам открыт — модератор уточнит у вас и у мастера.'} Открыть обращение →</span></a>;
  if(existing.error)return <section className="card stack" role="alert"><b>Не удалось проверить открытые обращения.</b><button type="button" className="btn ghost small" onClick={()=>void existing.reload()}>Повторить проверку</button></section>;
  if(!existing.data)return <section className="card stack" role="status">Проверяем открытые обращения…</section>;
  if(!open)return <button className="btn ghost" style={{borderStyle:'dashed'}} onClick={()=>setOpen(true)}>Работы не совпадают с тем, что указал мастер</button>;
  return <div className="card" style={{background:'var(--warn-soft)',borderColor:'rgba(255,178,122,.45)'}}>
    <b>Что не так с работами?</b>
    <label className="stack">Описание расхождения<textarea className="field" maxLength={WORKS_TEXT_MAX} disabled={busy} placeholder="Например: сделали ещё ремонт проводки, его нет в итоге мастера" value={text} onChange={e=>setText(e.target.value)}/></label>
    <span className="note">{text.length}/{WORKS_TEXT_MAX} символов</span>
    {uncertain&&<p role="status">Ответ не подтверждён. Проверяем открытые обращения; черновик сохранён.</p>}
    <div className="grid2">
      <button className="btn ghost small" disabled={busy} onClick={()=>{setOpen(false);}}>Отмена</button>
      <button className="btn small" disabled={busy||uncertain||!validOrderFeedback(text,WORKS_TEXT_MAX)} onClick={async()=>{
        if(lock.current)return;lock.current=true;setUncertain(true);
        try{
          const r=await run(()=>post('/api/support',{topic:'Спор о работах',text,orderId:id}),'Обращение принято');
          if(r?.id)setSent(r.id);
          else await existing.reload();
        }finally{lock.current=false;}
      }}>Открыть спор</button>
    </div>
    {uncertain&&!sent&&<button className="btn ghost small" disabled={busy} onClick={async()=>{try{const ticket=await readOpenOrderTicket(id,number,page=>get('/api/support/page?'+new URLSearchParams({status:'open',page:String(page),q:String(number),overdue:'0'})));existing.setData({ticket});setUncertain(false);}catch{setUncertain(true);}}}>Проверить открытые обращения</button>}
    <span className="note">Модератор увидит заявку, итог мастера и переписку. Приложите фото или чек в обращении, если есть.</span>
  </div>;
}

// Чат -----------------------------------------------------------------------

type ChatResume = {draft:string;oldest:number|null};
type ChatPanelProps = {id:string;status:string;open:boolean;setOpen:(open:boolean)=>void;
  resume:{current:ChatResume};authorizationSnapshot:object};
function Chat({id,status,open,setOpen,resume,authorizationSnapshot}:ChatPanelProps) {
  const {me,mode}=useMe();
  return <AccountOrderChat key={(me?.id??'guest')+':'+mode+':'+id+':'+(getToken()??'')}
    id={id} status={status} open={open} setOpen={setOpen} resume={resume} authorizationSnapshot={authorizationSnapshot}/>;
}
function AccountOrderChat({id,status,open,setOpen,resume,authorizationSnapshot}:ChatPanelProps) {
  const archived = ['completed', 'cancelled', 'no_performer'].includes(status);
  const { me } = useMe();
  const toast = useToast();
  const [msgs, setMsgs] = useState<any[]>([]);
  const [quick, setQuick] = useState<string[]>([]);
  const [people, setPeople] = useState<any[]>([]);
  const [text,setText]=useState(()=>resume.current.draft);
  const setDraft=(draft:string)=>{resume.current.draft=draft;setText(draft);};
  const [seen, setSeen] = useState(0);
  const [serverClosed, setServerClosed] = useState(false);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState<string|null>(null);
  const [retryVersion,setRetryVersion]=useState(0);
  const [sending,setSending]=useState(false);
  const sendingRef=useRef(false);
  const [sendError,setSendError]=useState('');
  type PendingChat = {body:string;kind:'text'|'quick';requestId:string};
  const pendingRef=useRef<PendingChat|null>(null);
  const [pending,setPending]=useState<PendingChat|null>(null);
  const session=useRef(getToken());
  const recoveryKey=useRef<string|null>(null);
  const [recovery,setRecovery]=useState<ChatRecovery|null>(null);
  const [recoveryReady,setRecoveryReady]=useState(false);
  const [recoveryWarning,setRecoveryWarning]=useState('');
  const [recoveryCheck,setRecoveryCheck]=useState(false);
  const [recoveryStatus,setRecoveryStatus]=useState('');
  const recoveredText=useRef<HTMLInputElement>(null);
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;pendingRef.current=null;};},[]);
  const currentSession=()=>mounted.current&&getToken()===session.current;
  const remember=(p:PendingChat|null)=>{pendingRef.current=p;setPending(p);};
  useEffect(()=>{
    let active=true;
    void (async()=>{
      try{
        if(!session.current||!me?.id)throw new Error('Нет активной сессии');
        const key=await chatRecoveryKey(session.current,me.id,id);
        if(!active||!currentSession())return;
        const saved=readChatRecovery(key);
        recoveryKey.current=key;setRecovery(saved);
      }catch{
        if(active&&currentSession())setRecoveryWarning('На этом устройстве восстановление после закрытия недоступно. Перед повторной отправкой проверьте историю.');
      }finally{if(active&&currentSession())setRecoveryReady(true);}
    })();
    return()=>{active=false;};
  },[]);
  const clearRecovered=(requestId:string)=>{
    if(recoveryKey.current){
      try{clearChatRecovery(recoveryKey.current,requestId);}
      catch{setRecoveryWarning('Не удалось очистить запись восстановления. Проверьте статус отправки при повторном открытии.');}
    }
    setRecovery(old=>old?.requestId===requestId?null:old);
  };
  const archiveLabel=archived||serverClosed;
  const readOnly = archiveLabel || loading || !!loadError || !recoveryReady;
  const box = useRef<HTMLDivElement>(null);

  const [older,setOlder]=useState<number|null>(null);
  const [paging,setPaging]=useState(false);
  const [historyTrimmed,setHistoryTrimmed]=useState(false);
  const AUTO_REFRESH_PAGE_LIMIT=10;
  const loaded=useRef<any[]>([]);
  const scrollDistance=useRef<number|null>(null);
  const refreshRef=useRef<()=>void>(()=>{});
  const olderRef=useRef<()=>void>(()=>{});
  useEffect(()=>{
    let alive=true,busy=false,queued=false;
    let followup:ReturnType<typeof setTimeout>|null=null;
    let cursor:number|null=null;
    const endpoint=`/api/orders/${id}/messages`;
    const readPage=async(mode:'latest'|'before',before?:number)=>{
      if(!alive||!currentSession())throw new Error('Сессия изменилась');
      const r=await get(endpoint+'?window='+mode+'&limit=100'+(before===undefined?'':'&cursor='+before));
      if(!r||!Array.isArray(r.messages)||r.page?.mode!==mode||typeof r.page.hasMore!=='boolean')
        throw new Error('Сервер не подтвердил страницу переписки');
      const rows=r.messages as any[];
      if(rows.length>100||rows.some((m,i)=>!Number.isSafeInteger(m.id)||m.id<=0||(i>0&&m.id<=rows[i-1].id)||
        (before!==undefined&&m.id>=before))||
        (r.page.hasMore&&(!rows.length||r.page.nextCursor!==rows[0].id))||
        (!r.page.hasMore&&r.page.nextCursor!==null))
        throw new Error('Сервер вернул некорректную страницу переписки');
      return r;
    };
    const publish=(rows:any[],r:any,next:number|null)=>{
      if(!alive||!currentSession())return;
      loaded.current=rows;
      resume.current.oldest=rows[0]?.id??null;
      cursor=next;setOlder(next);
      setMsgs(rows);
      setQuick(Array.isArray(r.quickReplies)?r.quickReplies:[]);
      setPeople(Array.isArray(r.participants)?r.participants:[]);
      setLoadError(null);
    };
    const fail=(error:unknown)=>{
      if(!alive||!currentSession())return;
      loaded.current=[];cursor=null;setOlder(null);setHistoryTrimmed(false);
      setMsgs([]);setQuick([]);setPeople([]);
      setLoadError(error instanceof Error?error.message:'Ошибка загрузки переписки');
    };
    function drain(){
      if(!alive||!currentSession()||!queued||followup!==null)return;
      queued=false;
      followup=setTimeout(()=>{followup=null;if(alive&&currentSession())void refresh();},250);
    }
    async function refresh(){
      if(!alive||!currentSession())return;
      if(busy||followup!==null){queued=true;setLoading(true);setPeople([]);setQuick([]);return;}
      queued=false;busy=true;
      const old=resume.current.oldest;
      const node=box.current;
      if(node&&node.scrollHeight-node.scrollTop-node.clientHeight>48)
        scrollDistance.current=node.scrollHeight-node.scrollTop;
      else scrollDistance.current=null;
      setLoading(true);setLoadError(null);
      setQuick([]);setPeople([]);
      try{
        const latest=await readPage('latest');
        if(!alive||!currentSession())return;
        let rows=latest.messages as any[],next:number|null=latest.page.nextCursor;
        // Revalidate a bounded newest contiguous window; older cached bodies
        // are discarded, never trusted across an authorization refresh.
        let pages=1;
        while(pages<AUTO_REFRESH_PAGE_LIMIT&&old!==null&&next!==null&&rows[0].id>old){
          const earlier=await readPage('before',next);
          if(!alive||!currentSession())return;
          rows=[...earlier.messages,...rows];next=earlier.page.nextCursor;pages++;
        }
        const trimmed=old!==null&&next!==null&&rows[0].id>old;
        setHistoryTrimmed(trimmed);
        if(trimmed)scrollDistance.current=null;
        publish(rows,latest,next);
      }catch(error){fail(error);}
      finally{
        busy=false;
        if(alive&&currentSession()){
          // If another signal arrived while reading, keep the composer and
          // history hidden until that authoritative follow-up has finished.
          if(!queued)setLoading(false);
          drain();
        }
      }
    }
    async function loadEarlier(){
      if(!alive||!currentSession()||busy||followup!==null||cursor===null)return;
      busy=true;setPaging(true);
      const node=box.current;
      scrollDistance.current=node?node.scrollHeight-node.scrollTop:null;
      try{
        const r=await readPage('before',cursor);
        if(!alive||!currentSession())return;
        publish([...r.messages,...loaded.current],r,r.page.nextCursor);
        if(r.page.nextCursor===null)setHistoryTrimmed(false);
      }catch(error){fail(error);}
      finally{
        busy=false;
        if(alive&&currentSession()){setPaging(false);if(queued)setLoading(true);drain();}
      }
    }
    refreshRef.current=()=>{void refresh();};
    olderRef.current=()=>{void loadEarlier();};
    const off=onEvent(e=>{
      // The parent handles connection_restored, rechecking order access first.
      // Its new authorized snapshot (or remount) starts the chat refresh.
      if(e.type==='chat'&&String(e.message?.order_id)===String(id))void refresh();
    });
    const foreground=()=>{if(document.visibilityState==='visible')void refresh();};
    window.addEventListener('online',foreground);
    document.addEventListener('visibilitychange',foreground);
    void refresh();
    return ()=>{alive=false;if(followup!==null)clearTimeout(followup);off();window.removeEventListener('online',foreground);
      document.removeEventListener('visibilitychange',foreground);
      refreshRef.current=()=>{};olderRef.current=()=>{};};
  },[id,status,retryVersion,authorizationSnapshot]);
  useEffect(()=>{
    if(loading||loadError||!open)return;
    const node=box.current;
    if(node)node.scrollTo(0,scrollDistance.current===null?node.scrollHeight:
      Math.max(0,node.scrollHeight-scrollDistance.current));
    scrollDistance.current=null;
  },[msgs,open,loading,loadError]);
  useEffect(()=>{
    if(open&&!loading&&!loadError)setSeen(previous=>Math.max(previous,msgs[msgs.length-1]?.id??0));
  },[open,msgs,loading,loadError]);

  async function checkRecovered(){
    if(!currentSession()||!recovery||pendingRef.current||loading||loadError||sendingRef.current)return;
    const saved=recovery;
    sendingRef.current=true;setRecoveryCheck(true);
    try{
      const result=await get(`/api/orders/${id}/messages/request/${saved.requestId}`);
      if(!currentSession())return;
      if(result?.state==='committed'&&Number.isSafeInteger(result.messageId)&&result.messageId>0&&result.kind===saved.kind){
        clearRecovered(saved.requestId);setRecoveryStatus('Предыдущая отправка подтверждена сервером.');
        refreshRef.current();
      }else if(result?.state==='not_observed'&&result.messageId===null){
        setRecoveryStatus('Сервер пока не подтвердил отправку. Для повтора введите точно прежний текст.');
      }else throw new Error('Не удалось проверить статус отправки');
    }catch(e){
      if(currentSession())setRecoveryStatus((e as Error).message??'Ошибка проверки статуса');
    }finally{if(currentSession()){sendingRef.current=false;setRecoveryCheck(false);}}
  }

  async function retryRecovered(){
    if(!currentSession()||!recovery||pendingRef.current||loading||loadError||sendingRef.current)return;
    const saved=recovery,body=recoveredText.current?.value??'';
    sendingRef.current=true;setRecoveryCheck(true);
    try{
      if(!body.trim()||await chatRecoveryDigest(saved.requestId,saved.kind,body)!==saved.digest){
        if(currentSession())setRecoveryStatus('Текст отличается от прежней отправки. Повтор не выполнен.');
        return;
      }
      if(!currentSession())return;
      remember({body,kind:saved.kind,requestId:saved.requestId});
    }catch{if(currentSession())setRecoveryStatus('Не удалось проверить прежний текст. Повтор не выполнен.');}
    finally{if(currentSession()){sendingRef.current=false;setRecoveryCheck(false);}}
    if(currentSession()&&pendingRef.current)void send('','text',true);
  }

  async function send(body: string, kind: 'text' | 'quick' = 'text', retry=false) {
    if(!currentSession()||sendingRef.current||loading||loadError||!recoveryReady)return;
    let attempt=pendingRef.current;
    if(retry){
      if(!attempt)return;
    }else{
      if(!body.trim()||readOnly||attempt||recovery)return;
      // getRandomValues also works in WebViews without crypto.randomUUID.
      try{
        const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));
        bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
        const hex=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
        const requestId=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
        attempt={body,kind,requestId};remember(attempt);
      }catch{
        setSendError('Не удалось создать безопасный идентификатор отправки. Сообщение не отправлено.');
        return;
      }
    }
    const request=attempt;
    if(!request)return;
    sendingRef.current=true;
    setSending(true);setSendError('');
    try {
      if(!retry&&recoveryKey.current){
        const digest=await chatRecoveryDigest(request.requestId,request.kind,request.body);
        if(!currentSession())return;
        const saved={requestId:request.requestId,kind:request.kind,digest};
        try{writeChatRecovery(recoveryKey.current,saved);setRecovery(saved);}
        catch(e){
          remember(null);
          setRecoveryWarning('Не удалось сохранить идентификатор. Сообщение не отправлено. Откройте чат снова.');
          return;
        }
      }
      const m = await post(`/api/orders/${id}/messages`, request);
      if(!currentSession())return;
      if(!Number.isSafeInteger(m?.id)||m.id<=0)throw new Error('Сервер не подтвердил отправку сообщения');
      clearRecovered(request.requestId);
      remember(null);
      refreshRef.current();
      // An edited/new draft is never overwritten by completion of an old send.
      if(request.kind==='text'&&resume.current.draft===request.body)setDraft('');
    } catch (e) {
      if(!currentSession())return;
      const error=e as {code?:string;status?:number;message?:string};
      if(error.code==='chat_closed'){setServerClosed(true);setQuick([]);}
      // A definitive rejection is not an ambiguous transport failure. No
      // automatic retries; uncertain attempts keep their exact payload and key.
      if(error.status===400||error.status===403||error.code==='chat_closed'||error.code==='request_id_conflict'){
        clearRecovered(request.requestId);
        remember(null);
        setSendError(error.message??'Сервер отклонил отправку.');
      }else{
        setSendError('Не получили подтверждение отправки. Проверяем её статус.');
        // A matching body in the history is not proof: confirm the exact
        // server-side idempotency key before unlocking the composer.
        try{
          const result=await get(`/api/orders/${id}/messages/request/${request.requestId}`);
          if(!currentSession())return;
          if(result?.state==='committed'&&Number.isSafeInteger(result.messageId)&&result.messageId>0&&result.kind===request.kind){
            clearRecovered(request.requestId);remember(null);setSendError('');
            setRecoveryStatus('Предыдущая отправка подтверждена сервером.');
            if(request.kind==='text'&&resume.current.draft===request.body)setDraft('');
            refreshRef.current();
            return;
          }else setSendError('Сервер пока не подтвердил отправку. Повторите именно эту отправку — новое сообщение не будет создано дважды.');
        }catch{if(currentSession())setSendError('Не удалось проверить отправку. Повторите именно эту отправку, когда появится связь.');}
      }
      refreshRef.current();
      toast(error.message??'Ошибка отправки');
    }finally{
      if(currentSession()){
        sendingRef.current=false;setSending(false);
      }
    }
  }

  // Свёрнут, пока не нажали: лента заявки не переполнена. Новые сообщения видно по счётчику.
  const fresh = loading||loadError?0:msgs.filter((m) => m.id>seen && m.sender_id && m.sender_id !== me?.id && m.kind !== 'system').length;
  if (!open) return (
    <button type="button" className="card" onClick={() => setOpen(true)} style={{ textAlign: 'left', cursor: 'pointer', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <b>{archiveLabel ? 'Архив переписки' : '💬 Чат по заявке'}</b>
      <span className="row" style={{ gap: 6 }}>
        {fresh > 0 && <span className="pill warn">новых: {fresh}</span>}
        <span className="note">{loadError?'ошибка загрузки · открыть для повтора':
          loading?'загружаем переписку':readOnly?'только чтение':
          msgs.length?`${msgs.length} загружено`:'открыть'} ▾</span>
      </span>
    </button>
  );
  return (
    <div className="card" aria-label={archiveLabel ? 'Архив переписки по заявке' : 'Чат по заявке'}>
      <button type="button" onClick={() => setOpen(false)} className="between" style={{ background: 'none', border: 0, padding: 0, color: 'inherit', cursor: 'pointer' }}><b>{archiveLabel ? 'Архив переписки' : 'Чат по заявке'}</b><span className="note">свернуть ▴</span></button>
      {(archived||serverClosed) && <span className="note">Заявка закрыта. История сообщений сохранена, новые сообщения недоступны. Для нового обращения используйте поддержку.</span>}
      {loadError&&<div className="stack" role="alert">
        <span className="note">Не удалось загрузить переписку: {loadError}</span>
        <button type="button" className="btn ghost small" onClick={()=>setRetryVersion(v=>v+1)}>
          Повторить загрузку переписки
        </button>
      </div>}
      {loading&&<span className="note" role="status">Загружаем переписку…</span>}
      {recoveryWarning&&<span className="note" role="status">{recoveryWarning}</span>}
      {recoveryStatus&&<span className="note" role="status">{recoveryStatus}</span>}
      {recovery&&!pending&&!loading&&!loadError&&<div className="stack">
        <span className="note">Есть неподтверждённая отправка из предыдущего сеанса. Сначала проверьте её статус.</span>
        <button type="button" className="btn ghost small" disabled={recoveryCheck} onClick={()=>{void checkRecovered();}}>Проверить статус отправки</button>
        {recoveryStatus.startsWith('Сервер пока')&&<>
          <input className="field" ref={recoveredText} placeholder="Точный прежний текст" maxLength={2000}/>
          <button type="button" className="btn ghost small" disabled={recoveryCheck} onClick={()=>{void retryRecovered();}}>Повторить сохранённую отправку</button>
        </>}
      </div>}
      {sendError&&<span className="note" role="alert">{sendError}</span>}
      {pending&&!sending&&!loading&&!loadError&&<div className="stack">
        <span className="note">Отправка без подтверждения: {pending.body}</span>
        <button type="button" className="btn ghost small" onClick={()=>{void send('','text',true);}}>Повторить прежнюю отправку</button>
        <span className="note">Сначала подтвердите прежнюю отправку. Новый черновик сохраняется. При выходе из заявки проверьте историю перед повторной отправкой.</span>
      </div>}
      {!loading&&!loadError&&people.length > 0 && <span className="note">В чате: {people.map((p) => p.you ? 'вы' : `${({ owner: 'владелец', driver: 'водитель', performer: 'исполнитель', support: '' } as Record<string, string>)[p.who]} ${p.name ?? ''}`.trim()).join(', ')}. Номера скрыты.</span>}
      {!loading&&!loadError&&historyTrimmed&&<span className="note" role="status">Показана свежая часть переписки. Более ранние сообщения доступны по кнопке ниже.</span>}
      {!loading&&!loadError&&older!==null&&<button type="button" className="btn ghost small" disabled={paging} onClick={()=>olderRef.current()}>{paging?'Загружаем…':'Загрузить более ранние сообщения'}</button>}
      <div className="msgs" ref={box}>
        {!loading&&!loadError&&msgs.length===0&&<span className="note">Сообщений пока нет</span>}
        {!loading&&!loadError&&msgs.map((m) => {
          const sys = m.kind === 'system' || !m.sender_id;
          const mine = m.sender_id === me?.id;
          return (
            <div key={m.id} className={`msg ${sys ? 'sys' : mine ? 'me' : ''}`}>
              {!sys && !mine && <span className="n">{m.sender_name ?? (m.sender_role === 'performer' ? 'Мастер' : m.sender_role === 'support' ? 'Поддержка' : 'Клиент')}</span>}
              <span className="b">{m.body}</span>
            </div>
          );
        })}
      </div>
      {!readOnly && (
        <>
          <div className="scroll-x">{quick.map((q) => <button key={q} type="button"
            className="chip" disabled={sending||!!pending||!!recovery} onClick={() => {void send(q,'quick');}}>{q}</button>)}</div>
          <form className="compose" onSubmit={(e) => { e.preventDefault();void send(text); }}>
            <input className="field" placeholder="Сообщение" value={text} onChange={(e) => setDraft(e.target.value)} maxLength={2000} />
            <button className="btn small" disabled={!text.trim()||sending||!!pending||!!recovery}>{sending?'…':'➤'}</button>
          </form>
        </>
      )}
    </div>
  );
}

// Деньги по заявке: клиенту — что списано и что вернули; админу — ещё и кнопка возврата
function PaymentsList({ id, admin, noPerformer = false }: { id: string; admin: boolean; noPerformer?: boolean }) {
  const {me}=useMe();
  const list=usePrivateRead<any[]>(()=>get(`/api/orders/${id}/payments`),
    'order-payments:'+(me?.id??'guest')+':'+id,
    (e:any)=>e.orderId===id);
  if(list.error)return <section className="card stack" role="alert">
    <b>Не удалось проверить актуальные платежи</b>
    <span className="note">Для проверки оплаты или возврата повторите запрос. Старые данные не показываются как новые.</span>
    <button type="button" className="btn ghost small" onClick={()=>{void list.reload();}}>
      Повторить загрузку платежей
    </button>
  </section>;
  if(list.loading)return <section className="card stack" role="status"><b>Оплата</b><span>Проверяем операции…</span></section>;
  if(!list.data?.length)return <section className="card stack" role="status"><b>Оплата</b><span>Операций пока нет</span></section>;
  return (
    <div className="card">
      <b>Оплата</b>
      {noPerformer && <span className="note">
        Исполнитель не найден. Ниже показаны только фактические финансовые операции
        по заявке; статус резерва или возврата определяется платёжной системой,
        а не предварительной стоимостью услуги.
      </span>}
      {list.data.map((p: any) => (
        <div key={p.id} className="stack" style={{ gap: 4 }}>
          <div className="sum"><span>{p.kind === 'call_out' ? 'Выезд' : p.kind === 'consult' ? 'Консультация' : 'Работа'} · {payStatus(p.status)}</span><span>{rub(p.total)}</span></div>
          <span className="note">{paymentDate(p.created_at)?'Операция от '+paymentDate(p.created_at):'Дата операции не указана'}</span>
          {p.refund_under_review===true && <span className="note" role="status">Запрос на возврат проверяется; это ещё не подтверждённый возврат.</span>}
          {p.refunded_amount > 0 && <div className="sum" style={{ color: 'var(--good-fg)' }}><span>Возвращено по данным платежа</span><span>{rub(p.refunded_amount)}</span></div>}
          {p.status === 'pending' && p.confirmation_url && !admin && !noPerformer && <a className="btn small" href={p.confirmation_url}>Оплатить {rub(p.total)}</a>}
          {admin && <RefundForm pay={p} onDone={list.reload} />}
        </div>
      ))}
    </div>
  );
}

const STAGES: [string, string][] = [
  ['searching', 'Бесплатно'], ['accepted', 'Мастеру 25%'], ['en_route_first_half', '50%'], ['en_route_second_half', '100%'],
  ['arrived', 'На месте · 100%'], ['performer_fault', 'Вина мастера · 0'],
];

function AdminPanel({ d, onDone }: { d: any; onDone: () => void }) {
  const { busy, run } = useAction();
  const [mode, setMode] = useState<'none' | 'discount' | 'complete' | 'cancel'>('none');
  const [amount, setAmount] = useState<number | null>(null);
  const [stage, setStage] = useState('');
  const [reason, setReason] = useState('');
  const dispute=d.unilateralClosure?.status==='disputed'||(d.events??[]).some((e:any)=>e.type==='amount_disputed');
  const hasPerformer=!!d.performer&&!['searching','no_performer','awaiting_owner'].includes(d.status);
  const changeMode=(next:typeof mode)=>{setMode(next);setReason('');setAmount(null);setStage('');};
  const reasonOK=validAdminReason(reason);
  const closed = ['completed', 'cancelled'].includes(d.status);
  const act = (fn: () => Promise<unknown>, text: string) => run(fn, text).then((r) => { if (r) { changeMode('none'); onDone(); } });
  return (
    <div id="order-admin-resolution" className="card" style={{ borderColor: 'var(--accent)' }}>
      <b>Администратор</b>
      <div className="row">
        {d.client && <a className="btn ghost small" href={`#/admin/user/${d.client.id}`}>Клиент: {d.client.company_name ?? d.client.name ?? 'карточка'}</a>}
        {d.performer && <a className="btn ghost small" href={`#/admin/user/${d.performer.id}`}>Исполнитель: {d.performer.name ?? 'карточка'}</a>}
      </div>
      {!closed && (
        <div className="scroll-x">
          {([['discount', 'Скидка'], ['complete', dispute?'Разрешить спор':'Исключительное завершение'], ['cancel', 'Отменить']] as const).filter(([k])=>k==='cancel'||hasPerformer).map(([k, n]) => (
            <button key={k} className="chip" aria-pressed={mode === k} disabled={busy} onClick={() => changeMode(mode === k ? 'none' : k)}>{n}</button>
          ))}
        </div>
      )}
      {closed && <span className="note">Заявка закрыта. Деньги можно вернуть в блоке «Оплата» ниже, исполнителю — начислить или списать в его карточке.</span>}
      {!closed&&mode === 'discount' && hasPerformer && (
        <>
          <span className="note">Скидку оплачивает площадка — исполнитель получит полностью. Клиент увидит её в сумме.</span>
          <RubInput value={amount} onChange={setAmount} placeholder="Скидка, ₽" />
          <input className="field" placeholder="Причина — клиент её увидит" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn" disabled={busy || amount == null || !reasonOK} onClick={() =>
            act(() => post(`/api/admin/orders/${d.id}/discount`, { amount, reason:reason.trim() }), 'Скидка применена')}>Дать скидку {rub(amount ?? 0)}</button>
        </>
      )}
      {!closed&&mode === 'complete' && hasPerformer && (
        <>
          <span className="note">Решение площадки: фиксируем сумму работы (без выезда {rub(d.money.callOut)}) и закрываем заявку. Это не подтверждение клиента и не доказательство оплаты.</span>
          <RubInput value={amount} onChange={setAmount} placeholder="Сумма работы, ₽" />
          <input className="field" placeholder="Как решили — увидят обе стороны" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn" disabled={busy || amount == null || !reasonOK || !d.performer} onClick={() =>
            act(() => post(`/api/admin/orders/${d.id}/resolve`, { action: 'complete', workAmount: amount, reason:reason.trim() }), 'Заявка закрыта')}>Закрыть заявку</button>
        </>
      )}
      {mode!=='none'&&<p className="note">Причина: минимум 3 символа после удаления пробелов по краям. Пояснение относится только к выбранному действию.</p>}
      {!closed&&mode === 'cancel' && (
        <>
          <span className="note">Выберите фактический этап отмены явно. Текущий статус: {d.statusLabel||STATUS[d.status]?.name||d.status}. Если выбранный этап отличается от состояния заявки, укажите причину расхождения. Процент — правило расчёта, а не подтверждение возврата. Фактический результат проверяется в платежах.</span>
          <div className="row">{STAGES.map(([k, n]) => <button key={k} className="chip" aria-pressed={stage === k} onClick={() => setStage(k)}>{n}</button>)}</div>
          <input className="field" placeholder="Причина — увидят обе стороны" value={reason} onChange={(e) => setReason(e.target.value)} />
          {!stage&&<p role="status" className="note">Выберите этап отмены; денежный исход не выбран автоматически.</p>}
          <button className="btn bad" disabled={busy || !stage || !reasonOK} onClick={() =>
            act(() => post(`/api/admin/orders/${d.id}/resolve`, { action: 'cancel', stage, reason:reason.trim() }), 'Заявка отменена')}>Отменить заявку</button>
        </>
      )}
    </div>
  );
}
