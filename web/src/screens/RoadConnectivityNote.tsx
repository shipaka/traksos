import { useEffect, useRef, useState } from 'react';
import { type ConnectivityNote, type NoteScope, type SignalObservation,
  validScope, scopeKey, createNote, confirmsNote } from '../roadConnectivityNote.ts';
import { readPending, savePending, clearConfirmed } from '../roadConnectivityStore.ts';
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
function NoteForScope({scope,allowNew,isCurrent,send}: Props) {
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
  const sendRef = useRef(send); sendRef.current = send;
  useEffect(() => {
    live.current = true;
    const epoch = ++generation.current;
    void readPending(currentScope.current).then(note => {
      if (live.current && generation.current === epoch) { setPending(note); setReady(true); }
    }).catch(() => { if (live.current && generation.current === epoch)
      setMessage('Не удалось прочитать локальную отметку. Отправка недоступна.'); });
    return () => { live.current = false; generation.current++;
      controller.current?.abort(); };
  }, []);
  async function transmit(note: ConnectivityNote, epoch: number) {
    if (!live.current || generation.current !== epoch || !isCurrent()) return;
    const abort = new AbortController(); controller.current = abort;
    try {
      const ack = await sendRef.current(note, abort.signal);
      if (!live.current || generation.current !== epoch || abort.signal.aborted) return;
      if (!confirmsNote(ack, note)) {
        setMessage('Отправка не подтверждена сервером. Отметка сохранена для повтора.');
        return;
      }
      await clearConfirmed(currentScope.current, note);
      const remaining = await readPending(currentScope.current);
      if (live.current && generation.current === epoch) {
        setPending(remaining);
        setMessage('Сервер подтвердил запись отметки.');
      }
    } catch {
      if (live.current && generation.current === epoch)
        setMessage('Нет подтверждения записи. Отметка сохранена для повтора.');
    } finally { if (controller.current === abort) controller.current = null; }
  }
  async function run(observation?: SignalObservation) {
    if (!ready || lock.current || !live.current || !isCurrent()) return;
    lock.current = true; setBusy(true); setMessage('');
    const epoch = generation.current;
    try {
      let note = await readPending(currentScope.current);
      if (!live.current || generation.current !== epoch) return;
      if (!note && observation && allowNew) {
        note = createNote(currentScope.current, observation, crypto.randomUUID(), new Date().toISOString());
        note = await savePending(currentScope.current, note,()=>live.current && generation.current===epoch && isCurrent());
      }
      if (!live.current || generation.current !== epoch) return;
      setPending(note);
      if (note) {
        if (observation) {
          setMessage('Отметка сохранена на устройстве. Сервер ещё не подтвердил запись.');
          if(autoRef.current && navigator.onLine!==false && !document.hidden)
            await transmit(note,epoch);
        } else await transmit(note, epoch);
      }
    } catch {
      if (live.current && generation.current === epoch) {
        setMessage('Не удалось подтвердить локальное сохранение. Обновите заявку перед повтором.');
        setReady(false);
      }
    } finally { lock.current = false;
      if (live.current && generation.current === epoch) setBusy(false); }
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
    <div className="sub">Отметка хранится на этом устройстве до подтверждения. Не используйте на общем устройстве без согласия.</div>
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
