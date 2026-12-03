import {useEffect,useState} from 'react';
import {get,getToken} from '../api.ts';
import {decodeExpenseReconciliation,reconciliationAmount,type ExpenseReconciliationPage} from './performerExpenseReconciliationView.ts';
import type {ExpensePeriod} from './performerExpenseView.ts';

import {decodeAllocatedReconciliation,type AllocatedReconciliation} from './performerExpenseAllocationHistoryView.ts';

type Amounts=ExpenseReconciliationPage['totals'];
function AmountLines({data,allocated=false}:{data:Amounts;allocated?:boolean}){
  return <>
    <div className="sum"><span>Начисления за работы</span><b>{data.earningEntries==='0'?'Нет записей':reconciliationAmount(data.earningsMinor)}</b></div>
    <div className="sum"><span>Внесённые расходы</span><b>{reconciliationAmount(data.expenseMinor)}</b></div>
    <div className="sum"><span>Начисления минус известные расходы</span><b>{reconciliationAmount(data.earningsLessKnownExpensesMinor)}</b></div>
    <div className="sum"><span>Проводки возвратов</span><b>{reconciliationAmount(data.refundChargesMinor)}</b></div>
    <div className="sum"><span>Корректировки</span><b>{reconciliationAmount(data.adjustmentsMinor)}</b></div>
    <div className="sum"><span>Проводки выплат</span><b>{reconciliationAmount(data.payoutsMinor)}</b></div>
    <span className="note">{allocated?'Положительных долей и прямых записей':'Записей расходов'}: {data.expenseEntries}. Финансовых проводок: {data.ledgerEntries}.</span>
  </>;
}
export function PerformerExpenseReconciliationPanel({period,allocated=false}:{period:ExpensePeriod;allocated?:boolean}){
  const [token]=useState(getToken);
  const [expanded,setExpanded]=useState(false);
  const [cursor,setCursor]=useState<string|null>(null);
  const [page,setPage]=useState<(ExpenseReconciliationPage|AllocatedReconciliation)|null>(null);
  const [failed,setFailed]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const update=()=>{setPage(null);setCursor(null);setRevision(n=>n+1);};
    window.addEventListener('traksos-expense-committed',update);
    return ()=>window.removeEventListener('traksos-expense-committed',update);
  },[]);
  useEffect(()=>{
    let current=true;
    setPage(null);setFailed(false);
    if(!expanded||!token||getToken()!==token)return;
    const q=new URLSearchParams(period);
    q.set('limit','30');
    if(cursor)q.set('afterOrderId',cursor);
    get<unknown>('/api/performer/expenses/'+(allocated?'allocated-reconciliation':'reconciliation')+'?'+q).then(raw=>{
      if(!current||getToken()!==token)return;
      const decoded=allocated?decodeAllocatedReconciliation(raw,period,cursor):decodeExpenseReconciliation(raw,period,cursor);
      if(decoded)setPage(decoded);else setFailed(true);
    }).catch(()=>{if(current&&getToken()===token)setFailed(true);});
    return ()=>{current=false;};
  },[expanded,token,period.fromDate,period.untilDate,cursor,revision,allocated]);
  if(!token||getToken()!==token)return null;
  return <div className="card stack">
    <b>Начисления и расходы по заявкам</b>
    <span className="note">Сравнение за выбранный период (МСК): даты проводок и даты внесённых расходов. Это неполная оценка, не прибыль, не банковское подтверждение и не остаток к выплате. Возвраты, корректировки и выплаты не входят в разницу начислений и расходов.</span>
    <button className="btn ghost small" aria-expanded={expanded} onClick={()=>{setPage(null);setCursor(null);setExpanded(x=>!x);}}>{expanded?'Свернуть детализацию':'Показать детализацию'}</button>
    {expanded&&<>
      {!page&&!failed&&<span role="status" className="note">Загрузка сопоставления…</span>}
      {failed&&<><span className="note">Не удалось получить сопоставление.</span><button className="btn ghost small" onClick={()=>setRevision(n=>n+1)}>Повторить</button></>}
      {page&&<>
        <b>Весь период</b><AmountLines data={page.totals} allocated={allocated}/>
        {allocated&&'actualExpenseEntries' in page&&<span className="note">Исходных расходов: {page.actualExpenseEntries}. Доли заменяют исходные нераспределённые суммы, а не увеличивают их.</span>}
        <span className="note">Доступных заявок с проводками или расходами: {page.totalOrders}.</span>
        {page.unlinked&&<div className="card stack"><b>Без привязки к заявкам</b><AmountLines data={page.unlinked} allocated={allocated}/></div>}
        {page.unavailable&&<div className="card stack"><b>Ранее связанные, недоступные заявки</b><AmountLines data={page.unavailable} allocated={allocated}/></div>}
        {!page.groups.length&&<span className="note">На этой странице нет доступных заявок с записями.</span>}
        {page.groups.map(g=><div className="card stack" key={g.orderId}>
          <a href={'#/order/'+g.orderId}>Заявка · {g.orderId}</a><AmountLines data={g} allocated={allocated}/>
        </div>)}
        {cursor&&<button className="btn ghost small" onClick={()=>{setPage(null);setCursor(null);}}>Первая страница</button>}
        {page.nextAfterOrderId&&<button className="btn ghost small" onClick={()=>{setPage(null);setCursor(page.nextAfterOrderId);}}>Следующая страница</button>}
        <button className="btn ghost small" onClick={()=>{setPage(null);setCursor(null);setRevision(n=>n+1);}}>Обновить сопоставление</button>
      </>}
    </>}
  </div>;
}
