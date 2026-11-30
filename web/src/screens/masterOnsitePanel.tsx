import {useEffect,useRef,useState} from 'react';
import {get,post,getToken,ApiError} from '../api.ts';
import {Field,Loading} from '../ui.tsx';
import {durationLabel} from './masterWorkTimeView.ts';
import {buildOnsiteCommand,decodeOnsiteReceipt,decodeOnsiteSnapshot,moscowLocal,onsiteLabels,sameCommand,
  type Command,type OnsitePhase,type Snapshot} from './masterOnsiteView.ts';

export function MasterOnsitePanel({orderId}:{orderId:string}){
  const [fence,setFence]=useState(0);
  const [visible,setVisible]=useState(()=>document.visibilityState==='visible');
  useEffect(()=>{
    const invalidate=()=>{setVisible(document.visibilityState==='visible');setFence(n=>n+1);};
    document.addEventListener('visibilitychange',invalidate);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return()=>{
      document.removeEventListener('visibilitychange',invalidate);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[]);
  return visible&&getToken()?<ScopedPanel key={orderId+':'+fence} orderId={orderId}/>:null;
}
function ScopedPanel({orderId}:{orderId:string}){
  const [token]=useState(getToken);
  const live=useRef(false),serial=useRef(0),inFlight=useRef(false);
  const path='/api/performer/orders/'+encodeURIComponent(orderId)+'/onsite-reports';
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [available,setAvailable]=useState(false),[open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);
  const [phase,setPhase]=useState<OnsitePhase>('diagnosis');
  const [start,setStart]=useState(''),[end,setEnd]=useState('');
  // A retry preserves the exact command while this authenticated panel lives.
  // Never send automatically or reuse the ID for edited values.
  const [pending,setPending]=useState<Command|null>(null);
  const valid=()=>live.current&&!!token&&getToken()===token&&document.visibilityState==='visible';
  const load=async(expected?:Command)=>{
    const seq=++serial.current;
    setSnapshot(null);setError(null);
    try{
      const data=decodeOnsiteSnapshot(await get<unknown>(path));
      if(!valid()||seq!==serial.current)return;
      if(!data)throw new Error('incompatible onsite response');
      setAvailable(true);setSnapshot(data);
      if(expected){
        if(expected.assignmentEventId!==data.assignmentEventId){
          setPending(null);setNotice(null);setError('Назначение изменилось. Проверьте историю.');
          return 'changed' as const;
        }else if(data.reports.some(r=>sameCommand(r,expected))){
          setPending(null);setStart('');setEnd('');setNotice('Запись сохранена.');
          return 'saved' as const;
        }
      }
    }catch(err){
      if(!valid()||seq!==serial.current)return;
      if(err instanceof ApiError&&[401,403,404].includes(err.status)){
        setAvailable(false);setPending(null);setNotice(null);
      }else setError('Не удалось получить историю. Повторите загрузку.');
    }
  };
  useEffect(()=>{
    live.current=true;
    if(valid())void load();
    return()=>{live.current=false;serial.current++;};
  },[path,token]);
  async function save(){
    if(!valid()||!snapshot||inFlight.current)return;
    let cmd=pending;
    if(cmd){
      if(cmd.assignmentEventId!==snapshot.assignmentEventId)return;
    }else{
      if(typeof globalThis.crypto?.randomUUID!=='function'){setError('Безопасное сохранение недоступно в этом браузере.');return;}
      cmd=buildOnsiteCommand(snapshot,globalThis.crypto.randomUUID(),phase,start,end,Date.now());
      if(!cmd){setError('Проверьте время, прибытие и пересечения с историей.');return;}
    }
    const command=cmd;
    inFlight.current=true;setBusy(true);setPending(command);setNotice(null);setError(null);
    try{
      const receipt=decodeOnsiteReceipt(await post<unknown>(path,command),command);
      if(!valid())return;
      if(!receipt)throw new Error('unverified receipt');
      setPending(null);setStart('');setEnd('');setNotice('Запись сохранена.');
      await load(command);
    }catch(err){
      if(!valid())return;
      if(err instanceof ApiError&&[401,403,404].includes(err.status)){
        setSnapshot(null);setAvailable(false);setPending(null);setNotice(null);
      }else if(err instanceof ApiError&&[400,409].includes(err.status)){
        // Server rejection, not a network timeout. Reload before allowing edits.
        setPending(null);await load();if(valid())setError('Запись не принята. Проверьте актуальную историю и интервал.');
      }else{
        const outcome=await load(command);
        if(valid()&&outcome!=='saved'&&outcome!=='changed')setError('Если запись не появилась в истории, повторите тот же запрос.');
      }
    }finally{
      inFlight.current=false;
      if(valid())setBusy(false);
    }
  }
  if(!available||!token||getToken()!==token||document.visibilityState!=='visible')return null;
  const draftValid=!!snapshot&&!!buildOnsiteCommand(snapshot,'00000000-0000-4000-8000-000000000001',phase,start,end,Date.now());
  return <section className="card" aria-label="Личные записи времени">
    <button type="button" className="btn ghost small" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      {open?'Скрыть записи времени':'Записать время работы'}
    </button>
    {open&&<div className="stack">
      <span className="note">Добровольные записи для личной статистики. Не меняют статус заявки и сумму оплаты.</span>
      {!snapshot?<><Loading error={error}/><button type="button" className="btn ghost small" disabled={busy}
        onClick={()=>{void load(pending??undefined);}}>Обновить историю</button></>:<>
        <span className="note">Время по Москве. Записывайте завершённые интервалы после прибытия.</span>
        {snapshot.canAppend&&<>
          <Field label="Этап"><select className="field" disabled={busy||!!pending} value={phase}
            onChange={e=>setPhase(e.target.value as OnsitePhase)}>
            {Object.entries(onsiteLabels).map(([p,label])=><option key={p} value={p}>{label}</option>)}
          </select></Field>
          <Field label="Начало (МСК)"><input className="field" type="datetime-local" disabled={busy||!!pending}
            value={start} onChange={e=>setStart(e.target.value)}/></Field>
          <Field label="Окончание (МСК)"><input className="field" type="datetime-local" disabled={busy||!!pending}
            value={end} onChange={e=>setEnd(e.target.value)}/></Field>
          {!pending&&!draftValid&&(start||end)&&<span className="note">Интервал должен быть не более 24 часов, после прибытия, без пересечений и не в будущем.</span>}
        </>}
        {(snapshot.canAppend||pending)&&<button type="button" className="btn small" disabled={busy||(!pending&&!draftValid)}
          onClick={()=>{void save();}}>{busy?'Сохранение…':pending?'Повторить ту же запись':'Сохранить запись'}</button>}
        {pending&&<span className="note">Ожидается подтверждение сохранения. Повтор не создаст новую запись.</span>}
        {!snapshot.canAppend&&!pending&&<span className="note">Добавление записей закрыто.</span>}
        <b>История записей</b>
        {!snapshot.reports.length&&<span className="note">Записей пока нет.</span>}
        {snapshot.reports.map(r=><div key={r.id} className="stack" style={{gap:4}}>
          <div className="sum"><span>{onsiteLabels[r.phase]}</span><b>{durationLabel(r.endMs-r.startMs)}</b></div>
          <span className="note">{moscowLocal(r.startMs).replace('T',' ')} — {moscowLocal(r.endMs).replace('T',' ')} МСК</span>
        </div>)}
        <button type="button" className="btn ghost small" disabled={busy}
          onClick={()=>{void load(pending??undefined);}}>Обновить историю</button>
      </>}
      {notice&&<span className="note" role="status">{notice}</span>}
      {error&&snapshot&&<span className="err" role="alert">{error}</span>}
    </div>}
  </section>;
}
