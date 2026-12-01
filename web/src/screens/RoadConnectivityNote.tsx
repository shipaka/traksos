import { useEffect, useRef, useState } from 'react';
import { type ConnectivityNote, type NoteScope, type SignalObservation,
  validScope, scopeKey, createNote, confirmsNote } from '../roadConnectivityNote.ts';
import { readPending, savePending, clearConfirmed, type RoadStorageFence } from '../roadConnectivityStore.ts';
import {localCurrent} from '../roadConnectivityLocalFence.ts';
type Props = {
  enabled: boolean; scope: NoteScope; sessionGeneration: string;
  maxAgeMs: number;
  allowNew: boolean;
  isCurrent: ()=>boolean;
  // Parent must enforce live role/order/capability at send time. Server must
  // authorize and commit idempotently; transport must honor the abort signal.
  send: (note: ConnectivityNote, signal: AbortSignal) => Promise<unknown>;
};
const labels: Record<SignalObservation, string> = {
  weak: 'Слабая связь', none: 'Нет связи', restored: 'Связь восстановилась',
};
export function RoadConnectivityNote(props: Props) {
  if (!props.enabled || !validScope(props.scope) || !props.sessionGeneration
      || !Number.isSafeInteger(props.maxAgeMs) || props.maxAgeMs <= 0) return null;
  return <NoteForScope key={scopeKey(props.scope)+':'+props.sessionGeneration} {...props}/>;
}
function NoteForScope({scope,allowNew,isCurrent,send,storageKey}: Props) {
  const [pending,setPending] = useState<ConnectivityNote|null>(null);
  const [ready,setReady] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [auto,setAuto] = useState(false);
  const autoRef=useRef(false);
  const lock = useRef(false);
  const live = useRef(false);
  const controller = useRef<AbortController|null>(null);
  const generation = useRef(0);
  const currentScope = useRef(scope);
  const localFence=useRef<RoadStorageFence|null>(null);
  const currentRef=useRef(isCurrent); currentRef.current=isCurrent;
  const sendRef = useRef(send); sendRef.current = send;
  useEffect(() => {
    live.current = true;
    const epoch = ++generation.current;
    const lifetime=new AbortController();
    const fence:RoadStorageFence={storageKey,signal:lifetime.signal,current:()=>live.current&&generation.current===epoch&&currentRef.current()};
    localFence.current=fence;
    const invalidate=()=>{
      lifetime.abort(); controller.current?.abort(); autoRef.current=false;
      setAuto(false); setPending(null); setReady(false); setBusy(false); setMessage('');
    };
    window.addEventListener('traksos-auth-session-change',invalidate);
    void readPending(currentScope.current,fence).then(note => {
      if(localCurrent(fence)){setPending(note);setReady(true);}
    }).catch(()=>{if(localCurrent(fence))
      setMessage('Не удалось прочитать локальную отметку. Отправка недоступна.');});
    return ()=>{live.current=false;generation.current++;lifetime.abort();
      controller.current?.abort();localFence.current=null;
      window.removeEventListener('traksos-auth-session-change',invalidate);};
  }, []);
  async function transmit(note: ConnectivityNote, fence:LocalFence) {
    if(!localCurrent(fence))return;
    const abort = new AbortController(); controller.current = abort;
    try {
      const ack = await sendRef.current(note, abort.signal);
      if(!localCurrent(fence)||abort.signal.aborted)return;
      if (!confirmsNote(ack, note)) {
        setMessage('Отправка не подтверждена сервером. Отметка сохранена для повтора.');
        return;
      }
      await clearConfirmed(currentScope.current,note,fence);
      const remaining=await readPending(currentScope.current,fence);
      if(localCurrent(fence)) {
        setPending(remaining);
        setMessage('Сервер подтвердил запись отметки.');
      }
    } catch {
      if(localCurrent(fence))
        setMessage('Нет подтверждения записи. Отметка сохранена для повтора.');
    } finally { if (controller.current === abort) controller.current = null; }
  }
  async function run(observation?: SignalObservation) {
    const fence=localFence.current;
    if(!ready||lock.current||!fence||!localCurrent(fence))return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      let note=await readPending(currentScope.current,fence);
      if(!localCurrent(fence))return;
      if (!note && observation && allowNew) {
        note = createNote(currentScope.current, observation, crypto.randomUUID(), new Date().toISOString());
        note = await savePending(currentScope.current,note,fence);
      }
      if(!localCurrent(fence))return;
      setPending(note);
      if (note) {
        if (observation) {
          setMessage('Отметка сохранена на устройстве. Сервер ещё не подтвердил запись.');
          if(autoRef.current && navigator.onLine!==false && !document.hidden)
            await transmit(note,fence);
        } else await transmit(note,fence);
      }
    } catch {
      if(localCurrent(fence)) {
        setMessage('Не удалось подтвердить локальное сохранение. Обновите заявку перед повтором.');
        setReady(false);
      }
    } finally { lock.current = false;
      if(localCurrent(fence)) setBusy(false); }
  }
  const runRef=useRef(run);runRef.current=run;
  useEffect(()=>{
    const reconnect=()=>{if(autoRef.current && !document.hidden && navigator.onLine!==false)
      void runRef.current();};
    window.addEventListener('online',reconnect);
    return ()=>window.removeEventListener('online',reconnect);
  },[]);
  if(!allowNew && ready && !pending)return null;
  return <section className="card stack" aria-label="Связь в районе поломки">
    <b>Связь в районе поломки</b>
    <div className="sub">Отметка со слов пользователя, не измерение покрытия. Сообщения и обновления заявки могут задерживаться.</div>
    <div className="sub">Отметка шифруется для текущей сессии и хранится на этом устройстве до подтверждения. Не используйте на общем устройстве без согласия.</div>
    <label><input type="checkbox" checked={auto} onChange={e=>{autoRef.current=e.target.checked;setAuto(e.target.checked);}}/> Отправлять эту отметку автоматически при восстановлении связи, пока заявка открыта на экране</label>
    {!pending && allowNew && (Object.keys(labels) as SignalObservation[]).map(observation =>
      <button key={observation} type="button" className="btn ghost small" disabled={!ready||busy}
        onClick={()=>void run(observation)}>{labels[observation]}</button>)}
    {pending && <>
      <div>{labels[pending.observation]} · {new Date(pending.observedAt).toLocaleString('ru-RU')}</div>
      <div className="sub">Ожидает подтверждения сервера</div>
      <button type="button" className="btn ghost small" disabled={!ready||busy}
        onClick={()=>void run()}>Отправить / повторить отправку</button>
    </>}
    {message && <div role="status">{message}</div>}
  </section>;
}
