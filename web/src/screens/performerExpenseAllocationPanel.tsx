import {useEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {Field} from '../ui.tsx';
import {decodeExpenseOrders,expenseAmount,expenseOrderLabel,type ExpenseItem,type ExpensePeriod,type ExpenseOrderOption,type ExpenseOrderPage,type ExpenseOrderCursor} from './performerExpenseView.ts';
import {allocationRequest,decodeAllocationPreview,type AllocationTarget,type AllocationRequest,type AllocationPreview} from './performerExpenseAllocationView.ts';

import {PerformerExpenseAllocationSave} from './performerExpenseAllocationSave.tsx';
import type {AllocationCommand} from './performerExpenseAllocationCommand.ts';

export function PerformerExpenseAllocationPanel({item,period,disabled,saveEnabled=false,onCommand}:{item:ExpenseItem;period:ExpensePeriod;disabled:boolean;saveEnabled?:boolean;onCommand?:(c:AllocationCommand)=>void}){
  const [token]=useState(getToken);
  const [expanded,setExpanded]=useState(false);
  const [purpose,setPurpose]=useState<AllocationRequest['purpose']>('shared');
  const [reimbursement,setReimbursement]=useState('');
  const [selected,setSelected]=useState<(AllocationTarget&{option:ExpenseOrderOption})[]>([]);
  const [cursor,setCursor]=useState<ExpenseOrderCursor|null>(null);
  const [page,setPage]=useState<ExpenseOrderPage|null>(null);
  const [failed,setFailed]=useState(false);
  const [revision,setRevision]=useState(0);
  const [preview,setPreview]=useState<AllocationPreview|null>(null);
  const [previewError,setPreviewError]=useState(false);
  const [busy,setBusy]=useState(false);
  const generation=useRef(0),mounted=useRef(false),lock=useRef(false);
  const scope=()=>mounted.current&&token!==null&&getToken()===token;
  function invalidate(){generation.current++;setPreview(null);setPreviewError(false);}
  useEffect(()=>{
    mounted.current=true;
    const reset=()=>{
      generation.current++;setPreview(null);setSelected([]);setPage(null);setCursor(null);setRevision(n=>n+1);
    };
    window.addEventListener('traksos-expense-committed',reset);
    return ()=>{mounted.current=false;generation.current++;window.removeEventListener('traksos-expense-committed',reset);};
  },[]);
  useEffect(()=>{
    let current=true;
    setPage(null);setFailed(false);
    if(!expanded||!scope())return;
    const q=new URLSearchParams(period);q.set('limit','30');
    if(cursor){q.set('afterDate',cursor.createdOn);q.set('afterId',cursor.id);}
    get<unknown>('/api/performer/expenses/orders?'+q).then(raw=>{
      if(!current||!scope())return;
      const decoded=decodeExpenseOrders(raw,period,cursor);
      if(decoded)setPage(decoded);else setFailed(true);
    }).catch(()=>{if(current&&scope())setFailed(true);});
    return ()=>{current=false;};
  },[expanded,token,period.fromDate,period.untilDate,cursor,revision]);
  const request=allocationRequest(item,purpose,reimbursement,
    selected.map(({orderId,weight})=>({orderId,weight})),selected.map(t=>t.option));
  const blocked=disabled||busy;
  async function calculate(){
    if(!scope()||blocked||lock.current||!request)return;
    const epoch=++generation.current;
    lock.current=true;setBusy(true);setPreview(null);setPreviewError(false);
    try{
      const raw=await post<unknown>('/api/performer/expenses/allocation-preview',request);
      if(!scope()||generation.current!==epoch)return;
      const result=decodeAllocationPreview(raw,request);
      if(result)setPreview(result);else setPreviewError(true);
    }catch{if(scope()&&generation.current===epoch)setPreviewError(true);}
    finally{lock.current=false;if(scope())setBusy(false);}
  }
  if(!token||getToken()!==token||item.voided||item.orderId!==null||item.linkedToOrder!==false)return null;
  return <div className="stack">
    <button className="btn ghost small" aria-expanded={expanded} disabled={blocked}
      onClick={()=>{invalidate();setExpanded(x=>!x);}}> {expanded?'Закрыть расчёт':'Рассчитать распределение расхода'}</button>
    {expanded&&<>
      <span className="note">Предварительный расчёт одного расхода. Не сохраняется и не изменяет историю, баланс или начисления.</span>
      <Field label="Назначение расчёта"><select className="field" disabled={blocked} value={purpose}
        onChange={e=>{invalidate();setPurpose(e.target.value as AllocationRequest['purpose']);}}>
        <option value="shared">Общий расход</option><option value="tool">Инструмент</option>
      </select></Field>
      <Field label="Предполагаемое возмещение, ₽ (необязательно)">
        <input className="field" inputMode="decimal" disabled={blocked} value={reimbursement}
          onChange={e=>{invalidate();setReimbursement(e.target.value);}}/>
      </Field>
      <span className="note">Возмещение — только ваша оценка, не подтверждённая оплата. Не прибавляется к доходам.</span>
      {!page&&!failed&&<span role="status" className="note">Загрузка заявок…</span>}
      {failed&&<><span className="note">Не удалось загрузить заявки.</span>
        <button className="btn ghost small" disabled={blocked} onClick={()=>setRevision(n=>n+1)}>Повторить</button></>}
      {page&&!page.items.length&&<span className="note">Нет заявок на этой странице.</span>}
      {page&&<Field label="Добавить заявку из выбранного периода"><select className="field" value="" disabled={blocked||selected.length>=20}
        onChange={e=>{const option=page.items.find(o=>o.id===e.target.value);
          if(!option||selected.some(t=>t.orderId===option.id))return;
          invalidate();setSelected(rows=>[...rows,{orderId:option.id,weight:1,option}]);}}>
        <option value="">Выберите заявку</option>
        {page.items.filter(o=>!selected.some(t=>t.orderId===o.id)).map(o=><option key={o.id} value={o.id}>{expenseOrderLabel(o)}</option>)}
      </select></Field>}
      {cursor&&<button className="btn ghost small" disabled={blocked} onClick={()=>{setPage(null);setCursor(null);}}>Первая страница заявок</button>}
      {page?.next&&<button className="btn ghost small" disabled={blocked} onClick={()=>{setPage(null);setCursor(page.next);}}>Следующие заявки</button>}
      {selected.map(t=><div className="card stack" key={t.orderId}>
        <span>{expenseOrderLabel(t.option)}</span>
        <Field label="Вес (1–10000)"><input className="field" type="number" min="1" max="10000" step="1"
          disabled={blocked} value={t.weight} onChange={e=>{invalidate();setSelected(rows=>rows.map(r=>r.orderId===t.orderId?{...r,weight:Number(e.target.value)}:r));}}/></Field>
        <button className="btn ghost small" disabled={blocked} onClick={()=>{invalidate();setSelected(rows=>rows.filter(r=>r.orderId!==t.orderId));}}>Убрать заявку</button>
      </div>)}
      <span className="note">Выберите 2–20 заявок. Одинаковые веса делят расход поровну; разные — пропорционально. Остаток копеек распределяется автоматически.</span>
      <button className="btn small" disabled={blocked||!request} onClick={()=>void calculate()}>{busy?'Расчёт…':'Рассчитать'}</button>
      {previewError&&<span role="alert" className="note">Расчёт недоступен. Обновите историю и проверьте выбранные заявки.</span>}
      {preview&&<div className="card stack">
        <b>Предварительное распределение</b>
        <div className="sum"><span>Исходный расход</span><b>{expenseAmount(preview.sourceAmountMinor)}</b></div>
        {preview.allocations.map(a=><div className="sum" key={a.orderId}>
          <span>{selected.find(t=>t.orderId===a.orderId)?.option.createdOn} · {a.orderId}</span><b>{expenseAmount(a.amountMinor)}</b>
        </div>)}
        <div className="sum"><span>Предполагаемое возмещение</span><b>{preview.expectedReimbursementMinor===null?'Неизвестно':expenseAmount(preview.expectedReimbursementMinor)}</b></div>
        <span className="note">Не сохранено. Исходная запись остаётся единственным расходом.</span>
        {saveEnabled&&request&&onCommand&&<PerformerExpenseAllocationSave request={request} preview={preview} disabled={blocked} onCommand={onCommand}/>}
      </div>}
    </>}
  </div>;
}
