import { useEffect, useRef, useState } from 'react';
import { type ConnectivityNote, type NoteScope, type SignalObservation,
  validScope, scopeKey, createNote, confirmsNote, canTransmit } from '../roadConnectivityNote.ts';
import { readPending, readPendingState, markRoadAttempt, savePending, clearConfirmed, discardUnavailablePending, prepareLocalRecovery, assertRoadLocalSession, type RoadLocalRecovery, type RoadStorageFence } from '../roadConnectivityStore.ts';
import {localCurrent} from '../roadConnectivityLocalFence.ts';
import {subscribeRoadLocalWake} from '../roadConnectivityWake.ts';
import {createRoadRefreshGate,matchesDisplayedPending,samePending} from '../roadConnectivityRefresh.ts';
import {withRoadCommandLock} from '../roadConnectivityCommandLock.ts';
import {RoadNetworkError} from '../roadConnectivityNetworkBudget.ts';
import type {RoadAttemptState} from '../roadConnectivityAttempt.ts';
import {createRoadAutoConsent,type RoadAutoAttempt} from '../roadConnectivityAutoConsent.ts';
import {probeRoadLock,inspectReadOnlyRoadReceipt,type RoadLockSupport} from '../roadConnectivityLockSupport.ts';
import type {RoadLocalSession} from '../roadConnectivitySession.ts';
import type {RoadReceiptOutcome,RoadSendMode} from '../roadConnectivitySync.ts';
import {ROAD_DISCARD_WARNING,type RoadDiscardDecision} from '../roadConnectivityDiscard.ts';
type Props = {
  enabled: boolean; scope: NoteScope; sessionGeneration: string; storageKey: CryptoKey; session:RoadLocalSession;
  maxAgeMs: number;
  allowNew: boolean;
  isCurrent: ()=>boolean;
  // Parent must enforce live role/order/capability at send time. Server must
  // authorize and commit idempotently; transport must honor the abort signal.
  send: (note: ConnectivityNote, signal: AbortSignal, mode:RoadSendMode) => Promise<RoadReceiptOutcome>;
  inspectDiscard:(note:ConnectivityNote,signal:AbortSignal)=>Promise<RoadDiscardDecision>;
};
const labels: Record<SignalObservation, string> = {
  weak: 'Слабая связь', none: 'Нет связи', restored: 'Связь восстановилась',
};
export function RoadConnectivityNote(props: Props) {
  if (!props.enabled || !validScope(props.scope) || !props.sessionGeneration
      || !Number.isSafeInteger(props.maxAgeMs) || props.maxAgeMs <= 0) return null;
  return <NoteForScope key={scopeKey(props.scope)+':'+props.sessionGeneration} {...props}/>;
}
function NoteForScope({scope,allowNew,maxAgeMs,isCurrent,send,storageKey,session,inspectDiscard}: Props) {
  const [pending,setPendingState] = useState<ConnectivityNote|null>(null);
  const [attemptState,setAttemptState]=useState<RoadAttemptState>('uncertain');
  const attemptRef=useRef<RoadAttemptState>('uncertain');
  const setAttempt=(value:RoadAttemptState)=>{attemptRef.current=value;setAttemptState(value);};
  const pendingRef=useRef<ConnectivityNote|null>(null);
  const setPending=(note:ConnectivityNote|null)=>{pendingRef.current=note;setPendingState(note);};
  const [ready,setReady] = useState(false);
  const [unavailable,setUnavailable] = useState(false);
  const [recovery,setRecovery] = useState<RoadLocalRecovery|null>(null);
  const [confirmedDiscard,setConfirmedDiscard] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [auto,setAuto] = useState(false);
  const [lockSupport,setLockSupportState]=useState<RoadLockSupport>('checking');
  const lockSupportRef=useRef<RoadLockSupport>('checking');
  const setLockSupport=(value:RoadLockSupport)=>{lockSupportRef.current=value;setLockSupportState(value);};
  const commandsAvailable=lockSupport==='available';
  const [clock,setClock]=useState(Date.now);
  const receiptOnly=!!pending&&(!allowNew||!canTransmit(pending,clock,maxAgeMs));
  useEffect(()=>{
    const refresh=()=>setClock(Date.now());
    refresh();
    const timer=setInterval(refresh,1000);
    window.addEventListener('focus',refresh);
    return ()=>{clearInterval(timer);window.removeEventListener('focus',refresh);};
  },[]);
  const autoConsent=useRef(createRoadAutoConsent());
  const revokeAuto=()=>{autoConsent.current.revoke();setAuto(false);};
  const policyRef=useRef({allowNew,maxAgeMs});policyRef.current={allowNew,maxAgeMs};
  const gateRef=useRef<ReturnType<typeof createRoadRefreshGate>|null>(null);
  const live = useRef(false);
  const controller = useRef<AbortController|null>(null);
  const generation = useRef(0);
  const currentScope = useRef(scope);
  const localFence=useRef<RoadStorageFence|null>(null);
  const currentRef=useRef(isCurrent); currentRef.current=isCurrent;
  const sendRef = useRef(send); sendRef.current = send;
  const autoAllowed=(note:ConnectivityNote|null)=>!!note&&!!localFence.current&&localCurrent(localFence.current)&&
    lockSupportRef.current==='available'&&!document.hidden&&policyRef.current.allowNew&&
    canTransmit(note,Date.now(),policyRef.current.maxAgeMs)&&samePending(note,pendingRef.current);
  useEffect(()=>{
    const hide=()=>{if(autoConsent.current.inFlight())setMessage('Автоотправка прервана. Статус доставки уточните по квитанции.');revokeAuto();};
    const visibility=()=>{if(document.hidden)hide();};
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',hide);
    return ()=>{document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);autoConsent.current.revoke();};
  },[]);
  useEffect(()=>{
    if(!autoConsent.current.validate(pending,autoAllowed(pending)))setAuto(false);
  },[pending,clock,allowNew,maxAgeMs,lockSupport]);
  useEffect(() => {
    live.current = true;
    const epoch = ++generation.current;
    const lifetime=new AbortController();
    const fence:RoadStorageFence={storageKey,session,signal:lifetime.signal,current:()=>live.current&&generation.current===epoch&&currentRef.current()};
    localFence.current=fence;
    const invalidate=()=>{
      lifetime.abort(); controller.current?.abort(); revokeAuto(); setUnavailable(true);
      setPending(null); setReady(false); setBusy(false); setRecovery(null); setConfirmedDiscard(false); setMessage('');
    };
    const gate=createRoadRefreshGate(()=>localCurrent(fence),async()=>{
      if(!localCurrent(fence))return;
      setBusy(true);
      try{
        // Distinguish invalid local session from an unreadable pending row.
        try{await assertRoadLocalSession(currentScope.current,fence);}
        catch{if(localCurrent(fence))invalidate();return;}
        const state=await readPendingState(currentScope.current,fence);
        if(!localCurrent(fence))return;
        const note=state?.note??null;
        const nextAttempt=state?.attempt??'uncertain';
        if(!samePending(pendingRef.current,note)||attemptRef.current!==nextAttempt){
          revokeAuto();setRecovery(null);setConfirmedDiscard(false);
          setPending(note);setAttempt(nextAttempt);
          setMessage('Локальные данные обновились. Статус доставки проверяется только по квитанции.');
        }
        setReady(true);
      }finally{if(localCurrent(fence))setBusy(false);}
    },()=>{
      if(!localCurrent(fence))return;
      revokeAuto();setPending(null);setReady(false);
      setRecovery(null);setConfirmedDiscard(false);
      setMessage('Не удалось прочитать локальную отметку. Отправка недоступна.');
    });
    gateRef.current=gate;
    const unsubscribe=subscribeRoadLocalWake(gate.wake);
    window.addEventListener('traksos-auth-session-change',invalidate);
    gate.wake();
    setLockSupport('checking');
    void probeRoadLock(currentScope.current,fence).then(result=>{
      if(localCurrent(fence)&&result)setLockSupport(result);
    }).catch(()=>{if(localCurrent(fence))setLockSupport('readonly');});
    return ()=>{live.current=false;generation.current++;gate.stop();unsubscribe();lifetime.abort();
      controller.current?.abort();autoConsent.current.revoke();gateRef.current=null;localFence.current=null;
      window.removeEventListener('traksos-auth-session-change',invalidate);};
  }, []);
  async function withScopeCommand(fence:RoadStorageFence,work:()=>Promise<void>){
    if(lockSupportRef.current!=='available')return;
    const result=await withRoadCommandLock(currentScope.current,fence,work);
    if(!localCurrent(fence)||result==='completed'||result==='cancelled')return;
    revokeAuto();
    setMessage(result==='busy'?'С отметкой работает другая вкладка. Проверьте состояние и повторите действие вручную.':
      'Безопасная межвкладочная блокировка недоступна. Изменения и отправка отключены; локальные данные не удалены.');
    if(result==='busy')gateRef.current?.wake();
    else if(result==='unavailable')setLockSupport('readonly');
  }
  async function recheckLock(){
    const fence=localFence.current;
    if(!fence||!localCurrent(fence)||lockSupportRef.current==='checking')return;
    const release=gateRef.current?.begin();if(!release)return;
    revokeAuto();setLockSupport('checking');setBusy(true);
    try{
      const result=await probeRoadLock(currentScope.current,fence);
      if(localCurrent(fence)&&result)setLockSupport(result);
    }catch{if(localCurrent(fence))setLockSupport('readonly');}
    finally{if(localCurrent(fence))setBusy(false);release();}
  }
  async function checkReceiptReadOnly(){
    const fence=localFence.current;
    const displayed=pending;
    if(lockSupportRef.current!=='readonly'||!ready||!displayed||!fence||!localCurrent(fence))return;
    const release=gateRef.current?.begin();if(!release)return;
    revokeAuto();setBusy(true);setMessage('');
    const abort=new AbortController();controller.current=abort;
    try{
      const result=await inspectReadOnlyRoadReceipt(currentScope.current,displayed,fence,
        ()=>readPending(currentScope.current,fence),
        note=>sendRef.current(note,abort.signal,'receipt_only'));
      if(!localCurrent(fence)||abort.signal.aborted)return;
      setMessage(result==='recorded'?'Сервер подтвердил эту отметку. Локальная запись сохранена: удаление недоступно в режиме чтения.':
        result==='unconfirmed'?'Квитанция пока не найдена. Новая отправка не выполнена, локальная запись не удалена.':
        'Локальная отметка изменилась. Проверьте обновлённую запись.');
      if(result==='changed')gateRef.current?.wake();
    }catch{
      if(localCurrent(fence))setMessage('Не удалось подтвердить квитанцию. Локальные данные не изменялись.');
    }finally{
      if(controller.current===abort)controller.current=null;
      if(localCurrent(fence))setBusy(false);release();
    }
  }
  async function transmit(note: ConnectivityNote, fence:RoadStorageFence, explicitReceiptOnly=false, attempt?:RoadAutoAttempt) {
    if(!localCurrent(fence)||attempt&&(attempt.signal.aborted||!autoAllowed(note)))return;
    const abort = new AbortController(); controller.current = abort;
    const stopAuto=()=>abort.abort();
    attempt?.signal.addEventListener('abort',stopAuto,{once:true});
    if(attempt?.signal.aborted)abort.abort();
    let acknowledged=false;
    try {
      await assertRoadLocalSession(currentScope.current,fence);
      if(!localCurrent(fence)||abort.signal.aborted||attempt&&!autoAllowed(note))return;
      const mode:RoadSendMode=explicitReceiptOnly||!allowNew||!canTransmit(note,Date.now(),maxAgeMs)?'receipt_only':'receipt_then_write';
      if(mode==='receipt_then_write'){
        const marked=await markRoadAttempt(currentScope.current,note,fence,!!attempt);
        if(!localCurrent(fence))return;
        if(!marked){revokeAuto();setMessage('Локальная отметка или её состояние изменились. Проверьте квитанцию.');gateRef.current?.wake();return;}
        setAttempt('uncertain');
        if(abort.signal.aborted||attempt&&!autoAllowed(note))return;
      }
      const outcome=await sendRef.current(note,abort.signal,mode);
      if(!localCurrent(fence)||abort.signal.aborted)return;
      if(outcome.kind==='not_confirmed'){
        revokeAuto();
        setMessage('Квитанция пока не найдена. Новая отправка не выполнена; прежняя отметка могла поступить на сервер. Локальная запись сохранена.');
        return;
      }
      if(!confirmsNote(outcome.receipt,note))throw Error('Unconfirmed receipt');
      acknowledged=true;
      await clearConfirmed(currentScope.current,note,fence);
      const remaining=await readPending(currentScope.current,fence);
      if(localCurrent(fence)) {
        revokeAuto();
        setPending(remaining);
        setMessage('Сервер подтвердил запись отметки.');
      }
    } catch (error) {
      if(localCurrent(fence)){
        revokeAuto();
        if(error instanceof RoadNetworkError&&!acknowledged){
          setMessage(error.outcomeUnknown?'Результат отправки неизвестен. Проверьте квитанцию по прежней отметке перед повтором.':'Не удалось проверить квитанцию или разрешение сервера. Новая отправка в этой попытке не начата.');
          gateRef.current?.wake();return;
        }
        setPending(null);setReady(false);
        setMessage(acknowledged?'Сервер подтвердил отметку, но локальное состояние не подтверждено. Проверьте локальное восстановление.':'Результат отправки или локального сохранения не подтверждён. Проверьте локальное восстановление перед повтором.');
      }
    } finally { attempt?.signal.removeEventListener('abort',stopAuto);if (controller.current === abort) controller.current = null; }
  }
  async function run(observation?: SignalObservation, explicitReceiptOnly=false, automatic=false) {
    const fence=localFence.current;
    const ticket=automatic?autoConsent.current.peek():null;
    if(automatic&&!ticket)return;
    if(!automatic)revokeAuto();
    if(lockSupportRef.current!=='available'||!ready||!fence||!localCurrent(fence)){if(automatic)revokeAuto();return;}
    const release=gateRef.current?.begin();if(!release){if(automatic)revokeAuto();return;}
    const displayed=pending;
    setBusy(true); setMessage('');
    try {
      await withScopeCommand(fence,async()=>{
      const actual=await readPendingState(currentScope.current,fence);
      let note=actual?.note??null;
      if(!localCurrent(fence))return;
      setAttempt(actual?.attempt??'uncertain');
      if(automatic&&actual?.attempt!=='fresh'){revokeAuto();gateRef.current?.wake();return;}
      if(!matchesDisplayedPending(displayed,note)){
        revokeAuto();setPending(note);
        setMessage('Локальная отметка изменилась. Выберите действие заново.');return;
      }
      if (!note && observation && allowNew&&!explicitReceiptOnly) {
        note = createNote(currentScope.current, observation, crypto.randomUUID(), new Date().toISOString());
        note = await savePending(currentScope.current,note,fence);
        if(localCurrent(fence))setAttempt('fresh');
      }
      if(!localCurrent(fence))return;
      setPending(note);
      if (note) {
        if (observation) {
          setMessage('Отметка сохранена на устройстве. Сервер ещё не подтвердил запись.');
        } else if(automatic){
          const attempt=ticket?autoConsent.current.take(ticket,note,autoAllowed(note)&&navigator.onLine!==false):null;
          setAuto(false);
          if(attempt){try{await transmit(note,fence,false,attempt);}finally{attempt.finish();}}
        }else await transmit(note,fence,explicitReceiptOnly);
      }
      });
    } catch {
      if(localCurrent(fence)) {
        revokeAuto();setPending(null);setRecovery(null);setConfirmedDiscard(false);
        setMessage('Локальное сохранение не подтверждено. Проверьте локальное восстановление перед повтором.');
        setReady(false);
      }
    } finally { if(localCurrent(fence)){if(automatic)revokeAuto();setBusy(false);}release(); }
  }
  async function discardUnavailable(){
    const fence=localFence.current;
    const note=pending;
    if(lockSupportRef.current!=='available'||!ready||!note||!fence||!localCurrent(fence))return;
    if(!window.confirm(ROAD_DISCARD_WARNING)||!localCurrent(fence))return;
    const release=gateRef.current?.begin();if(!release)return;
    setBusy(true);revokeAuto();setMessage('');
    const abort=new AbortController();controller.current=abort;
    try{
      await withScopeCommand(fence,async()=>{
      const result=await discardUnavailablePending(currentScope.current,note,fence,
        ()=>inspectDiscard(note,abort.signal));
      if(!localCurrent(fence)||abort.signal.aborted)return;
      const remaining=await readPending(currentScope.current,fence);
      if(!localCurrent(fence)||abort.signal.aborted)return;
      setPending(remaining);
      setMessage(result==='confirmed'?'Сервер подтвердил прежнюю отметку.':result==='discarded'
        ?'Удалена только локальная отметка. Её статус на сервере неизвестен.':result==='changed'
        ?'Локальная запись изменилась. Удаление не выполнено.':'Удаление не разрешено по текущим данным. Отметка сохранена.');
      });
    }catch{
      if(localCurrent(fence)){
        setPending(null);setReady(false);
        setMessage('Результат локальной проверки или удаления не подтверждён. Проверьте локальное восстановление.');
      }
    }finally{
      if(controller.current===abort)controller.current=null;
      if(localCurrent(fence))setBusy(false);release();
    }
  }
  async function inspectRecovery(){
    const fence=localFence.current;
    if(ready||!fence||!localCurrent(fence))return;
    const release=gateRef.current?.begin();if(!release)return;
    setBusy(true);setRecovery(null);setConfirmedDiscard(false);
    try{
      const action=await prepareLocalRecovery(currentScope.current,fence);
      if(!localCurrent(fence))return;
      if(action){setRecovery(action);setMessage('Найдена локальная отметка, которую нельзя открыть в текущей сессии.');}
      else{
        const note=await readPending(currentScope.current,fence);
        if(localCurrent(fence)){setPending(note);setReady(true);setMessage('Локальные данные доступны.');}
      }
    }catch{if(localCurrent(fence))setMessage('Безопасное восстановление недоступно. Данные не удалены.');}
    finally{if(localCurrent(fence))setBusy(false);release();}
  }
  async function discardRecovery(){
    const fence=localFence.current;
    if(lockSupportRef.current!=='available'||!recovery||!confirmedDiscard||!fence||!localCurrent(fence))return;
    const release=gateRef.current?.begin();if(!release)return;
    setBusy(true);setRecovery(null);setConfirmedDiscard(false);
    revokeAuto();
    try{
      await withScopeCommand(fence,async()=>{
      const removed=await recovery.discard();
      if(!localCurrent(fence))return;
      const note=await readPending(currentScope.current,fence);
      if(localCurrent(fence)){
        setPending(note);setReady(true);
        setMessage(removed?'Удалена только локальная отметка. Её статус на сервере неизвестен.':'Локальная запись изменилась. Удаление не выполнено.');
      }
      });
    }catch{if(localCurrent(fence))setMessage('Не удалось подтвердить результат локальной очистки. Проверьте запись повторно.');}
    finally{if(localCurrent(fence))setBusy(false);release();}
  }
  const runRef=useRef(run);runRef.current=run;
  useEffect(()=>{
    const reconnect=()=>{if(autoConsent.current.peek() && !document.hidden && navigator.onLine!==false)
      void runRef.current(undefined,false,true);};
    window.addEventListener('online',reconnect);
    return ()=>window.removeEventListener('online',reconnect);
  },[]);
  if(unavailable)return <section className="card stack" aria-label="Связь в районе поломки"><b>Локальные отметки недоступны</b><div className="sub" role="status">Не удалось подтвердить текущий локальный контекст. Откройте заявку заново.</div></section>;
  if(!allowNew && ready && !pending)return null;
  return <section className="card stack" aria-label="Связь в районе поломки">
    <b>Связь в районе поломки</b>
    <div className="sub">Отметка со слов пользователя, не измерение покрытия. Сообщения и обновления заявки могут задерживаться.</div>
    <div className="sub">Отметка шифруется для текущей сессии и хранится на этом устройстве до подтверждения. Не используйте на общем устройстве без согласия.</div>
    {lockSupport==='checking'&&<div className="sub" role="status">Проверяем возможность безопасной работы с отметками.</div>}
    {lockSupport==='readonly'&&<div className="stack"><div className="sub" role="status">Режим чтения: безопасная блокировка недоступна на этом устройстве. Отправка и удаление отключены; квитанцию можно проверить без изменения записи.</div><button type="button" className="btn ghost small" disabled={busy} onClick={()=>void recheckLock()}>Проверить совместимость снова</button></div>}
    <label><input type="checkbox" checked={auto&&attemptState==='fresh'&&commandsAvailable&&!receiptOnly&&allowNew} disabled={!pending||attemptState!=='fresh'||!commandsAvailable||!ready||busy||receiptOnly||!allowNew} onChange={e=>{if(e.target.checked)setAuto(autoConsent.current.arm(pending,attemptRef.current==='fresh'&&autoAllowed(pending)));else revokeAuto();}}/> Один раз автоматически отправить эту сохранённую отметку при восстановлении связи, пока заявка открыта</label>
    {!pending && allowNew && (Object.keys(labels) as SignalObservation[]).map(observation =>
      <button key={observation} type="button" className="btn ghost small" disabled={!commandsAvailable||!ready||busy}
        onClick={()=>void run(observation)}>{labels[observation]}</button>)}
    {pending && <>
      <div>{labels[pending.observation]} · {new Date(pending.observedAt).toLocaleString('ru-RU')}</div>
      <div className="sub">{receiptOnly?'Новая отправка недоступна по сроку или правилам. Можно проверить только квитанцию.':attemptState==='uncertain'?'Отметка могла быть отправлена ранее. Автоотправка отключена; сначала проверьте квитанцию.':'Ожидает подтверждения сервера'}</div>
      {commandsAvailable&&<><button type="button" className="btn ghost small" disabled={!ready||busy}
        onClick={()=>void run(undefined,receiptOnly||attemptState==='uncertain')}>{receiptOnly||attemptState==='uncertain'?'Проверить квитанцию':'Отправить отметку'}</button>
      {!receiptOnly&&attemptState==='fresh'&&<button type="button" className="btn ghost small" disabled={!ready||busy} onClick={()=>void run(undefined,true)}>Только проверить квитанцию</button>}
      {!receiptOnly&&attemptState==='uncertain'&&<button type="button" className="btn ghost small" disabled={!ready||busy} onClick={()=>{if(window.confirm('Повторить отправку именно этой отметки? Сначала будет проверена квитанция.'))void run();}}>Проверить и повторить вручную</button>}
      <button type="button" className="btn ghost small" disabled={!ready||busy} onClick={()=>void discardUnavailable()}>Проверить возможность локального удаления</button></>}
      {lockSupport==='readonly'&&<button type="button" className="btn ghost small" disabled={!ready||busy} onClick={()=>void checkReceiptReadOnly()}>Проверить квитанцию без удаления</button>}
    </>}
    {!ready && !recovery && <button type="button" className="btn ghost small" disabled={busy}
      onClick={()=>void inspectRecovery()}>Проверить локальное восстановление</button>}
    {recovery && <div className="stack">
      <div className="sub">Отметка могла уже поступить на сервер. Удаление с устройства не отменяет её на сервере, не подтверждает доставку и не создаёт новую заявку. Несохранённые на сервере сведения будут потеряны.</div>
      <label><input type="checkbox" checked={confirmedDiscard} disabled={busy||!commandsAvailable}
        onChange={e=>setConfirmedDiscard(e.target.checked)}/> Понимаю последствия удаления локальной отметки</label>
      <button type="button" className="btn ghost small" disabled={!commandsAvailable||busy||!confirmedDiscard}
        onClick={()=>void discardRecovery()}>Удалить только локальную отметку</button>
      <button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>{setRecovery(null);setConfirmedDiscard(false);}}>Отмена</button>
    </div>}
    {message && <div role="status">{message}</div>}
  </section>;
}
