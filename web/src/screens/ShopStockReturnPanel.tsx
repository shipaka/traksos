import {useState} from 'react';
import {randomReceivingId} from './shopReceivingEditorView.ts';
import type {ReceivingView} from './shopReceivingView.ts';
import type {ReturnGrant,ReturnClientView,StockReturnPair} from './shopStockReturnClient.ts';
import {allowReturnPanelAction,blankReturnDraft,buildStockReturnReview,readStockReturnOptions,returnPanelActions,type ReturnDraft} from './shopStockReturnPanelView.ts';

type Props={enabled?:boolean;grant:ReturnGrant;receiving:ReceivingView;rawOptions:unknown;state:ReturnClientView;
  epoch:string;currentEpoch:()=>string;live:()=>boolean;
  onRefresh:()=>void;onCheckReceipt:()=>void;onSubmit:(pair:StockReturnPair,reviewed:true)=>void};
export function ShopStockReturnPanel(p:Props){
  if(p.enabled!==true||!p.grant.canReceipt||!p.live()||!allowReturnPanelAction(p.epoch,p.currentEpoch(),true)||
    p.grant.orderId!==p.receiving.orderId||p.grant.legalScope!==p.receiving.legalScope||
    p.grant.authorityRevision!==p.receiving.authorityRevision)return null;
  return <ReturnCard key={p.epoch} {...p}/>;
}
function ReturnCard(p:Props){
  const [draft,setDraft]=useState<ReturnDraft>(blankReturnDraft),[review,setReview]=useState<StockReturnPair|null>(null);
  const [checked,setChecked]=useState(false),[message,setMessage]=useState(''),[sent,setSent]=useState(false);
  const options=readStockReturnOptions(p.rawOptions,p.grant,p.receiving),actions=returnPanelActions(p.state,p.grant,options);
  const live=()=>allowReturnPanelAction(p.epoch,p.currentEpoch(),p.live());
  const change=(x:Partial<ReturnDraft>)=>{if(live()&&!sent){setDraft(d=>({...d,...x}));setReview(null);setChecked(false);setMessage('');}};
  const prepare=()=>{
    if(!live()||!actions.review||!options||sent)return;
    try{
      const pair=buildStockReturnReview(p.grant,p.receiving,options,draft,{receivingEventId:randomReceivingId(),
        stockEventId:randomReceivingId(),returnRef:randomReceivingId()});
      setReview(pair);setChecked(false);setMessage(pair?'':'Проверьте партию, количество, время, причину и документы.');
    }catch{setMessage('Не удалось подготовить возврат.');}
  };
  const submit=()=>{
    if(!live()||!actions.review||!review||!checked||sent)return;
    // The parent must synchronously lock dispatch and revalidate the exact
    // epoch before invoking the retained client; this card owns no journal.
    setSent(true);setChecked(false);p.onSubmit(review,true);
  };
  const c=options?.choices.find(x=>x.receiptLineId===draft.receiptLineId);
  return <section className="card stack" aria-label="Возврат запчастей со склада">
    <b>Возврат поставщику со склада</b>
    <span className="note">Учитываются только подтверждённые складские партии. Возврат денег и закрытие претензии не выполняются.</span>
    {p.state.state==='busy'&&<span className="note" role="status">Проверяем операцию…</span>}
    {p.state.state==='unresolved'&&<span className="note" role="status">Результат не подтверждён. Возврат мог сохраниться. Не оформляйте его повторно.</span>}
    {p.state.state==='blocked'&&<span className="note" role="status">Оформление заблокировано. Проверьте права, журнал незавершённых операций или обратитесь в поддержку.</span>}
    {p.state.state==='disabled'&&<span className="note">Сначала проверьте состояние журнала.</span>}
    {p.state.state==='confirmed'&&<div className="stack" role="status"><b>Возврат подтверждён</b>
      <span className="note">Запись приёмки №{p.state.receipt.receivingVersion} · складская операция №{p.state.receipt.stockVersion}</span>
      <span className="note">Обновите сверку приёмки и складские остатки перед следующей операцией.</span></div>}
    <button type="button" className="btn ghost small" disabled={!actions.refresh||sent} onClick={()=>{if(live()&&actions.refresh&&!sent)p.onRefresh();}}>Обновить состояние возвратов</button>
    {actions.receipt&&<button type="button" className="btn" onClick={()=>{if(live())p.onCheckReceipt();}}>Проверить результат возврата</button>}
    {p.state.state==='idle'&&!actions.review&&<span className="note">Нет подтверждённых доступных партий или документов для возврата.</span>}
    {actions.review&&options&&<div className="stack">
      <label>Складская партия<select className="field" disabled={sent} value={draft.receiptLineId}
        onChange={e=>change({receiptLineId:e.currentTarget.value})}><option value="">Выберите партию</option>
        {options.choices.map(x=><option key={x.receiptLineId} value={x.receiptLineId}>{x.brand} · {x.article} · {x.warehouseLabel} · до {x.maximum} шт.</option>)}
      </select></label>
      {c&&<span className="note">Подтверждённое доступное количество: {c.maximum} шт.</span>}
      <label>Количество<input className="field" inputMode="numeric" maxLength={4} disabled={sent} value={draft.quantity} onChange={e=>change({quantity:e.currentTarget.value})}/></label>
      <label>Фактическое время передачи<input className="field" type="datetime-local" disabled={sent} value={draft.observedAt} onChange={e=>change({observedAt:e.currentTarget.value})}/></label>
      <label>Причина возврата<textarea className="field" maxLength={2000} disabled={sent} value={draft.reason} onChange={e=>change({reason:e.currentTarget.value})}/></label>
      <b>Подтверждающие документы и фото</b>
      {options.evidence.map(e=><label className="row" key={e.referenceId}><input type="checkbox" checked={draft.references.includes(e.referenceId)}
        disabled={sent||(!draft.references.includes(e.referenceId)&&draft.references.length>=20)}
        onChange={x=>change({references:x.currentTarget.checked?[...draft.references,e.referenceId]:draft.references.filter(r=>r!==e.referenceId)})}/>
        {e.kind==='photo'?'Фото':'Документ'} · {e.label}</label>)}
      {!review&&<button type="button" className="btn" disabled={sent} onClick={prepare}>Проверить данные возврата</button>}
      {review&&<div className="card stack"><b>Подтверждение складского возврата</b>
        <span>{c?.brand} · {c?.article} · {c?.warehouseLabel}</span>
        <span>Количество: {review.stock.action.quantity} шт.</span>
        <span>Причина: {review.stock.action.reason}</span>
        <span className="note">Время: {new Date(review.receiving.observation.observedAt).toLocaleString('ru-RU')} · документов и фото: {review.receiving.observation.evidenceRefs.length}</span>
        {options.evidence.filter(e=>review.receiving.observation.evidenceRefs.includes(e.referenceId)).map(e=><span className="note" key={e.referenceId}>{e.label}</span>)}
        <label className="row"><input type="checkbox" checked={checked} disabled={sent} onChange={e=>{if(live()&&!sent)setChecked(e.currentTarget.checked);}}/>Подтверждаю фактическую передачу товара поставщику и списание указанного количества со склада.</label>
        <button type="button" className="btn" disabled={!checked||sent} onClick={submit}>Подтвердить возврат</button>
        <button type="button" className="btn ghost small" disabled={sent} onClick={()=>change({})}>Изменить данные</button>
      </div>}
      {message&&<span className="note" role="status">{message}</span>}
    </div>}
  </section>;
}
