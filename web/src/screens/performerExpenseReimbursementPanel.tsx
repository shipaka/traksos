import {useEffect,useState} from 'react';
import {get,getToken} from '../api.ts';
import {expenseAmount,type ExpenseItem} from './performerExpenseView.ts';
import {reconciliationAmount} from './performerExpenseReconciliationView.ts';
import {decodeReimbursementEvidence,type ReimbursementEvidence} from './performerExpenseReimbursementView.ts';

export function PerformerExpenseReimbursementPanel({item,disabled=false}:{item:ExpenseItem;disabled?:boolean}){
  const [token]=useState(getToken);
  const [opened,setOpened]=useState(false);
  const [revision,setRevision]=useState(0);
  const [data,setData]=useState<ReimbursementEvidence|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const refresh=()=>{setData(null);setRevision(n=>n+1);};
    window.addEventListener('traksos-expense-committed',refresh);
    return ()=>window.removeEventListener('traksos-expense-committed',refresh);
  },[]);
  useEffect(()=>{
    let current=true;
    setData(null);setFailed(false);
    if(!opened||item.voided||!token||getToken()!==token)return;
    const q=new URLSearchParams({expenseId:item.id});
    get<unknown>('/api/performer/expenses/reimbursement-evidence?'+q).then(raw=>{
      if(!current||getToken()!==token)return;
      const decoded=decodeReimbursementEvidence(raw,item);
      if(decoded)setData(decoded);else setFailed(true);
    }).catch(()=>{if(current&&getToken()===token)setFailed(true);});
    return ()=>{current=false;};
  },[opened,token,item.id,item.amountMinor,item.spentOn,item.category,item.orderId,item.linkedToOrder,item.voided,revision]);
  if(!token||getToken()!==token||item.voided)return null;
  return <div className="card stack">
    <button className="btn ghost small" aria-expanded={opened} disabled={disabled}
      onClick={()=>{setData(null);setOpened(x=>!x);}}>{opened?'Свернуть сверку':'Сверка возмещения'}</button>
    {opened&&<>
      <span className="note">Оплата работ по заявке не доказывает отдельное возмещение материалов или инструмента.</span>
      {!data&&!failed&&<span role="status" className="note">Загрузка проводок…</span>}
      {failed&&<><span className="note">Не удалось получить сведения. Возмещение не подтверждено.</span>
        <button className="btn ghost small" disabled={disabled} onClick={()=>setRevision(n=>n+1)}>Повторить</button></>}
      {data&&<>
        <div className="sum"><span>Исходный расход</span><b>{expenseAmount(item.amountMinor)}</b></div>
        <div className="sum"><span>Предполагаемое возмещение</span><b>{data.estimatedReimbursementMinor===null?'Неизвестно':expenseAmount(data.estimatedReimbursementMinor)}</b></div>
        <div className="sum"><span>Подтверждённое возмещение</span><b>Нет подтверждённых данных</b></div>
        {data.revision!==null&&<span className="note">Версия распределения: {data.revision}</span>}
        {data.unavailableMinor>0&&<div className="sum"><span>Доли недоступных заявок</span><b>{expenseAmount(data.unavailableMinor)}</b></div>}
        {data.unlinkedMinor>0&&<div className="sum"><span>Без привязки</span><b>{expenseAmount(data.unlinkedMinor)}</b></div>}
        <span className="note">Ниже — ваши проводки по заявкам за всё время, не за выбранный период. Одна заявка может относиться к нескольким расходам; эти суммы нельзя складывать между расходами. Не подтверждают поступление в банк.</span>
        {data.contexts.map(c=><div className="card stack" key={c.orderId}>
          <a href={'#/order/'+c.orderId}>Заявка · {c.orderId}</a>
          <div className="sum"><span>Доля расхода</span><b>{expenseAmount(c.costMinor)}</b></div>
          <div className="sum"><span>Начисления</span><b>{reconciliationAmount(c.earningMinor)}</b></div>
          <div className="sum"><span>Возвраты / удержания</span><b>{reconciliationAmount(c.refundChargesMinor)}</b></div>
          <div className="sum"><span>Проводки выплат</span><b>{reconciliationAmount(c.payoutMinor)}</b></div>
          <span className="note">Проводок: {c.postingEntries}; начислений, связанных с оплатой работ: {c.workPaymentLinkedEarningEntries}.</span>
        </div>)}
        <button className="btn ghost small" disabled={disabled} onClick={()=>{setData(null);setRevision(n=>n+1);}}>Обновить сверку</button>
      </>}
    </>}
  </div>;
}
