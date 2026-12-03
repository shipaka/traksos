import {useEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {expenseAmount} from './performerExpenseView.ts';
import {decodeAllocationHistory,cancelAllocationCommand,confirmsAllocationCancel,type AllocationHistory,type AllocationCancel} from './performerExpenseAllocationHistoryView.ts';

const endpoint='/api/performer/expenses/allocation-versions';
// Candidate only. Parent must mount only after server capability, role/session
// scope and candidate schema have been approved. No auto retry of writes.
export function PerformerExpenseAllocationHistoryPanel({expenseId,enabled,scopeKey,disabled=false}:{
  expenseId:string;enabled:boolean;scopeKey:string;disabled?:boolean}){
  if(!enabled||!scopeKey||!getToken())return null;
  return <ScopedHistory key={scopeKey+':'+expenseId} expenseId={expenseId} disabled={disabled}/>;
}
function ScopedHistory({expenseId,disabled}:{expenseId:string;disabled:boolean}){
  const [token]=useState(getToken);
  const [expanded,setExpanded]=useState(false);
  const [before,setBefore]=useState<number|null>(null);
  const [history,setHistory]=useState<AllocationHistory|null>(null);
  const [failed,setFailed]=useState(false);
  const [revision,setRevision]=useState(0);
  const [confirm,setConfirm]=useState(false);
  const [pending,setPending]=useState<AllocationCancel|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const alive=useRef(false),lock=useRef(false);
  const scope=()=>alive.current&&token!==null&&getToken()===token;
  useEffect(()=>{
    alive.current=true;
    const refresh=()=>{setHistory(null);setBefore(null);setRevision(n=>n+1);setConfirm(false);};
    window.addEventListener('traksos-expense-committed',refresh);
    return ()=>{alive.current=false;window.removeEventListener('traksos-expense-committed',refresh);};
  },[]);
  useEffect(()=>{
    let current=true;
    setHistory(null);setFailed(false);setConfirm(false);
    if(!expanded||!scope())return;
    const q=new URLSearchParams({expenseId,limit:'20'});
    if(before!==null)q.set('beforeRevision',String(before));
    get<unknown>(endpoint+'?'+q).then(raw=>{
      if(!current||!scope())return;
      const decoded=decodeAllocationHistory(raw,expenseId,before);
      if(decoded)setHistory(decoded);else setFailed(true);
    }).catch(()=>{if(current&&scope())setFailed(true);});
    return ()=>{current=false;};
  },[expanded,before,revision,expenseId,token]);
  async function submit(command:AllocationCancel){
    if(!scope()||disabled||lock.current)return;
    lock.current=true;setBusy(true);setPending(command);setNotice('');
    try{
      const raw=await post<unknown>(endpoint,command);
      if(!scope())return;
      if(!confirmsAllocationCancel(raw,command))throw Error('Unconfirmed allocation cancellation');
      setPending(null);setConfirm(false);setNotice('Отмена записана. Обновляем историю.');
      setHistory(null);setBefore(null);setRevision(n=>n+1);
      window.dispatchEvent(new Event('traksos-expense-committed'));
    }catch{if(scope())setNotice('Ответ не подтверждён. Повторите ту же команду или проверьте историю.');}
    finally{lock.current=false;if(scope())setBusy(false);}
  }
  function cancel(){
    if(!history||pending||before!==null||!confirm||!globalThis.crypto?.randomUUID)return;
    const command=cancelAllocationCommand(history,crypto.randomUUID());
    if(command)void submit(command);
  }
  if(!token||getToken()!==token)return null;
  const blocked=disabled||busy||pending!==null;
  return <div className="card stack">
    <button className="btn ghost small" aria-expanded={expanded} disabled={busy||pending!==null}
      onClick={()=>{setExpanded(x=>!x);setBefore(null);setConfirm(false);}}>
      {expanded?'Свернуть историю распределений':'История распределений'}
    </button>
    {expanded&&<>
      <span className="note">Распределение не изменяет исходный расход и не подтверждает оплату.</span>
      {notice&&<span role="status" className="note">{notice}</span>}
      {pending&&<><button className="btn small" disabled={disabled||busy} onClick={()=>void submit(pending)}>Повторить ту же отмену</button>
        <span className="note">Не создавайте новую команду до выяснения результата. После перезагрузки проверьте историю.</span></>}
      {!history&&!failed&&<span role="status" className="note">Загрузка истории…</span>}
      {failed&&<><span className="note">Не удалось получить историю.</span>
        <button className="btn ghost small" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Повторить загрузку</button></>}
      {history&&<>
        <div className="sum"><span>Текущая версия</span><b>{history.currentRevision||'Нет'}</b></div>
        <span className="note">{history.effective?'Распределение действует':history.sourceActive?'Действующего распределения нет':'Исходный расход больше не действует'}</span>
        {!history.items.length&&<span className="note">Записей на этой странице нет.</span>}
        {history.items.map(v=><div className="card stack" key={v.revision}>
          <b>Версия {v.revision} · {v.action==='cancel'?'Отмена':v.purpose==='tool'?'Инструмент':'Общий расход'}</b>
          <div className="sum"><span>Исходный расход · {v.sourceSpentOn}</span><b>{expenseAmount(v.sourceAmountMinor)}</b></div>
          {v.allocations.map((p,i)=><div className="sum" key={i}>
            <span>{p.available?p.orderId:'Недоступная заявка'} · вес {p.weight}</span><b>{expenseAmount(p.amountMinor)}</b>
          </div>)}
          {v.action==='save'&&<div className="sum"><span>Неподтверждённое возмещение</span><b>{v.expectedReimbursementMinor===null?'Неизвестно':expenseAmount(v.expectedReimbursementMinor)}</b></div>}
        </div>)}
        {history.effective&&before===null&&!confirm&&<button className="btn ghost small" disabled={blocked||!globalThis.crypto?.randomUUID}
          onClick={()=>setConfirm(true)}>Отменить действующее распределение</button>}
        {confirm&&<><span className="note">Доли будут отменены новой версией. Исходный расход и история сохранятся.</span>
          <button className="btn small" disabled={blocked} onClick={cancel}>Подтвердить отмену</button>
          <button className="btn ghost small" disabled={blocked} onClick={()=>setConfirm(false)}>Назад</button></>}
        {before!==null&&<button className="btn ghost small" disabled={busy} onClick={()=>{setBefore(null);setConfirm(false);}}>К последним версиям</button>}
        {history.nextBeforeRevision!==null&&<button className="btn ghost small" disabled={busy} onClick={()=>{setBefore(history.nextBeforeRevision);setConfirm(false);}}>Более ранние версии</button>}
        <button className="btn ghost small" disabled={busy} onClick={()=>{setBefore(null);setRevision(n=>n+1);setConfirm(false);}}>Обновить историю</button>
      </>}
    </>}
  </div>;
}
