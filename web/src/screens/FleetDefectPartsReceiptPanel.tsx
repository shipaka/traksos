import {useLayoutEffect,useRef,useState} from 'react';
import type {FleetDefectPartsClient} from './fleetDefectPartsClient.ts';
import {sameReceiptGrant,visibleReceiptPage,normalizeReceiptFilter,
  type ReceiptGrant,type ReceiptEnvelope,type ReceiptFilter} from './fleetDefectPartsReceiptModel.ts';

type Props={grant:ReceiptGrant|null;client:FleetDefectPartsClient;
  isCurrent:(g:ReceiptGrant)=>boolean};
// Parent supplies the actual historical permission and must invalidate on
// every account/role/scope change. This panel never retries an evidence POST.
export function FleetDefectPartsReceiptPanel({grant,client,isCurrent}:Props){
  if(!grant||!sameReceiptGrant(grant,grant)||!isCurrent(grant))return null;
  const g=grant.scope;
  const key=JSON.stringify([g.accountId,g.organizationId,g.vehicleId,g.sheetId,g.revision,g.sessionEpoch,g.generation,g.canRequestReview]);
  return <Scoped key={key} grant={grant} client={client} isCurrent={isCurrent}/>;
}
function Scoped({grant,client,isCurrent}:Omit<Props,'grant'>&{grant:ReceiptGrant}){
  const [requestId,setRequestId]=useState(''),[envelope,setEnvelope]=useState<ReceiptEnvelope|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [,tick]=useState(0),seq=useRef(0),locked=useRef(false),active=useRef(false);
  const live=()=>active.current&&isCurrent(grant)&&navigator.onLine&&!document.hidden;
  useLayoutEffect(()=>{
    active.current=true;
    const invalidate=()=>{
      seq.current++;setEnvelope(null);setRequestId('');setError('');
    };
    const timer=window.setInterval(()=>tick(n=>n+1),1000);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    window.addEventListener('offline',invalidate);
    document.addEventListener('visibilitychange',invalidate);
    return()=>{
      active.current=false;seq.current++;window.clearInterval(timer);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
      window.removeEventListener('offline',invalidate);
      document.removeEventListener('visibilitychange',invalidate);
    };
  },[client]);
  async function load(raw:ReceiptFilter){
    if(locked.current||!live())return;
    let filter:ReceiptFilter;
    try{filter=normalizeReceiptFilter(raw)}catch{setError('Проверьте идентификатор операции');setEnvelope(null);return;}
    locked.current=true;const serial=++seq.current;
    setBusy(true);setError('');setEnvelope(null);
    try{
      const data=await client.readReceipts(grant,filter,isCurrent);
      if(serial===seq.current&&live()&&sameReceiptGrant(grant,data.grant))setEnvelope(data);
    }catch{
      if(serial===seq.current&&live())setError('Не удалось получить квитанции. Проверьте доступ и соединение.');
    }finally{
      locked.current=false;
      if(active.current)setBusy(false);
    }
  }
  if(!isCurrent(grant)||!navigator.onLine||document.hidden)return null;
  const page=visibleReceiptPage(grant,envelope,performance.now());
  return <section className="card stack" aria-label="История подтверждений запчастей">
    <h3>Квитанции подтверждений</h3>
    <p className="note">Редакция {grant.scope.revision}. Только ваши сохранённые операции. Квитанция не означает текущую совместимость детали.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();void load({requestId:requestId.trim().toLowerCase()});}}>
      <label>Идентификатор операции<input className="field" value={requestId} maxLength={36}
        disabled={busy} onChange={e=>{setRequestId(e.target.value);setEnvelope(null);setError('');}}/></label>
      <button className="btn ghost" type="submit" disabled={busy||!requestId.trim()}>Найти квитанцию</button>
    </form>
    <button className="btn ghost" type="button" disabled={busy} onClick={()=>void load({beforeEventId:null})}>
      Последние квитанции
    </button>
    {busy&&<p role="status">Загружаем историю…</p>}
    {error&&<p role="alert">{error}</p>}
    {envelope&&!page&&<p role="status">Данные устарели. Запросите историю снова.</p>}
    {page&&<>
      {page.observation==='not_observed'&&<p role="status">Квитанция не обнаружена. Это не доказывает, что операция не была сохранена. Не создавайте повторное подтверждение до выяснения результата.</p>}
      {page.items.map(i=><article key={i.eventId} className="card stack">
        <b>Запись обнаружена</b>
        <p>{new Date(i.recordedAt).toLocaleString('ru-RU')}</p>
        <p style={{overflowWrap:'anywhere'}}>Операция: {i.requestId}</p>
        <p style={{overflowWrap:'anywhere'}}>Квитанция: {i.eventId}</p>
      </article>)}
      {page.nextBeforeEventId&&<button className="btn ghost" type="button" disabled={busy}
        onClick={()=>{if(visibleReceiptPage(grant,envelope,performance.now()))void load({beforeEventId:page.nextBeforeEventId});}}>
        Более ранние записи
      </button>}
    </>}
    {client.hasUnresolvedEvidence&&<p className="note">Результат отправки остаётся неопределённым. Просмотр истории не снимает блокировку новой операции.</p>}
  </section>;
}
