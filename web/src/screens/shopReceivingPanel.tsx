import {useEffect,useRef,useState} from 'react';
import {getToken,post,fmtTime} from '../api.ts';
import {useMe} from '../ui.tsx';
import {ShopReceivingEditor} from './shopReceivingEditor.tsx';
import {receivingOrderLines,readReceivingView,type OrderLine,type ReceivingView} from './shopReceivingView.ts';

export function ShopReceivingPanel({orderId,items,enabled,editorEnabled,attachmentsEnabled}:{orderId:string;items:unknown;enabled?:boolean;editorEnabled?:boolean;attachmentsEnabled?:boolean}){
  const {me}=useMe(),token=getToken(),expected=receivingOrderLines(items);
  if(enabled!==true||!me?.id||!token||!expected)return null;
  return <Session key={JSON.stringify([me.id,token,orderId,expected,editorEnabled===true,attachmentsEnabled===true])} orderId={orderId} expected={expected} token={token} actorId={me.id} editorEnabled={editorEnabled===true} attachmentsEnabled={attachmentsEnabled===true}/>;
}
function Session({orderId,expected,token,actorId,editorEnabled,attachmentsEnabled}:{orderId:string;expected:OrderLine[];token:string;actorId:string;editorEnabled:boolean;attachmentsEnabled:boolean}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [data,setData]=useState<ReceivingView|null>(null),[saved,setSaved]=useState(false);
  const alive=useRef(false),epoch=useRef(0),invalid=useRef(false),lock=useRef(false);
  const live=()=>alive.current&&!invalid.current&&getToken()===token&&document.visibilityState!=='hidden'&&navigator.onLine!==false;
  const clear=()=>{epoch.current++;lock.current=false;setOpen(false);setData(null);setBusy(false);setError(false);setSaved(false);};
  useEffect(()=>{
    alive.current=true;
    const auth=()=>{invalid.current=true;clear();};
    const visibility=()=>{if(document.visibilityState==='hidden')clear();};
    window.addEventListener('traksos-auth-external-change',auth);
    window.addEventListener('traksos-auth-expired',auth);
    window.addEventListener('offline',clear);
    document.addEventListener('visibilitychange',visibility);
    return()=>{alive.current=false;epoch.current++;window.removeEventListener('traksos-auth-external-change',auth);
      window.removeEventListener('traksos-auth-expired',auth);window.removeEventListener('offline',clear);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const load=async()=>{
    if(!live()||lock.current)return;
    const g=++epoch.current;lock.current=true;setOpen(true);setBusy(true);setError(false);setSaved(false);setData(null);
    try{
      const next=readReceivingView(await post<unknown>('/api/shop/receiving/read',{orderId}),orderId,expected);
      if(!next)throw Error('Invalid receiving DTO');
      if(live()&&epoch.current===g)setData(next);
    }catch{if(live()&&epoch.current===g)setError(true);}
    finally{if(live()&&epoch.current===g){lock.current=false;setBusy(false);}}
  };
  if(!live()&&open)return null;
  return <div className="stack">
    <button type="button" className="btn ghost small" aria-expanded={open} onClick={()=>open?clear():void load()}>
      {open?'Скрыть сверку':'Сверка полученных запчастей'}
    </button>
    {open&&<section className="card stack" aria-label="Сверка полученных запчастей">
      {busy&&<span className="note" role="status">Проверяем историю приёмки…</span>}
      {error&&<span className="note" role="status">Сверка недоступна или история изменилась. Проверьте подключение и полномочия.</span>}
      {!busy&&<button type="button" className="btn ghost small" onClick={()=>void load()}>Обновить сверку</button>}
      {data&&<div className="stack">
        <b>{data.deliveriesClosed?'Поставки отмечены завершёнными':'Поставки не закрыты'}</b>
        <span className="note">Версия {data.version} · {data.hasOpenDiscrepancy?'Есть расхождения для проверки':'По записанным наблюдениям расхождений нет'}</span>
        {data.version===0&&<span className="note">Наблюдений приёмки пока нет. Фактическое получение не подтверждено.</span>}
        {data.lines.map(l=><div className="card stack" key={l.productId}>
          <b>{l.name}</b>
          <span className="note">{[l.brand,l.article].filter(Boolean).join(' · ')||'Марка или артикул не указаны'}</span>
          <span>Заказано: {l.ordered} · принято нетто: {l.acceptedNet}</span>
          <span className="note">Наблюдалось: {l.observed} · возвращено: {l.returned}</span>
          <span className="note">{data.deliveriesClosed?'Непокрытое количество':'Ещё ожидается или не подтверждено'}: {l.outstanding}{l.overage>0?' · излишек: '+l.overage:''}</span>
          {(l.heldRemaining>0||l.rejectedRemaining>0)&&<span className="note">На проверке: {l.heldRemaining} · отклонено и не возвращено: {l.rejectedRemaining}</span>}
          {(l.differentIdentity>0||l.unknownIdentity>0||l.damaged>0||l.unknownCondition>0)&&<span className="note">В истории: другая марка/артикул — {l.differentIdentity}; неизвестная идентичность — {l.unknownIdentity}; повреждения — {l.damaged}; состояние неизвестно — {l.unknownCondition}.</span>}
        </div>)}
        {data.unallocated.observed>0&&<span className="note">Позиции без привязки к заказу: {data.unallocated.observed} · осталось: {data.unallocated.remaining}</span>}
        <details><summary>История наблюдений · {data.events.length}</summary>
          {data.events.map(e=><div key={e.sequence} className="stack">
            <b>№{e.sequence} · {e.kind==='batch'?'Партия':e.kind==='return'?'Возврат':'Завершение поставок'}</b>
            <span className="note">{fmtTime(e.observedAt)}{e.quantity===null?'':' · '+e.quantity+' шт.'} · ссылок к событию: {e.evidenceCount}</span>
          </div>)}
        </details>
        {saved&&<span className="note" role="status">Наблюдение подтверждено сервером.</span>}
        {editorEnabled&&<ShopReceivingEditor key={JSON.stringify([data.legalScope,data.authorityRevision,data.version])} view={data} expected={expected} actorId={actorId} token={token} live={live} attachmentsEnabled={attachmentsEnabled}
          onSaved={next=>{if(live()){setData(next);setSaved(true);}}}/>}
        <span className="note">Сверка не подтверждает совместимость, не закрывает претензию и не меняет остатки, оплату или статус заказа.</span>
      </div>}
    </section>}
  </div>;
}
