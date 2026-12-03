import {useEffect,useState} from 'react';
import {get,getToken} from '../api.ts';
import {decodeAllocationHistory,type AllocationHistory} from './performerExpenseAllocationHistoryView.ts';
import {makeAllocationSave,type AllocationCommand} from './performerExpenseAllocationCommand.ts';
import type {AllocationRequest,AllocationPreview} from './performerExpenseAllocationView.ts';

export function PerformerExpenseAllocationSave({request,preview,disabled,onCommand}:{
  request:AllocationRequest;preview:AllocationPreview;disabled:boolean;onCommand:(c:AllocationCommand)=>void}){
  const [token]=useState(getToken);
  const [history,setHistory]=useState<AllocationHistory|null>(null);
  const [failed,setFailed]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [confirm,setConfirm]=useState(false);
  useEffect(()=>{
    let current=true;
    setHistory(null);setFailed(false);setConfirm(false);
    if(!token||getToken()!==token)return;
    const q=new URLSearchParams({expenseId:request.expenseId,limit:'20'});
    get<unknown>('/api/performer/expenses/allocation-versions?'+q).then(raw=>{
      if(!current||getToken()!==token)return;
      const decoded=decodeAllocationHistory(raw,request.expenseId,null);
      if(decoded)setHistory(decoded);else setFailed(true);
    }).catch(()=>{if(current&&getToken()===token)setFailed(true);});
    return ()=>{current=false;};
  },[request.expenseId,token,refresh]);
  if(!token||getToken()!==token)return null;
  const ready=!!history?.sourceActive&&history.currentRevision<2147483647;
  function save(){
    if(disabled||!confirm||!history||!globalThis.crypto?.randomUUID||getToken()!==token)return;
    const command=makeAllocationSave(request,preview,history,crypto.randomUUID());
    if(command){setConfirm(false);onCommand(command);}
  }
  return <div className="stack">
    {!history&&!failed&&<span role="status" className="note">Получаем текущую версию распределения…</span>}
    {failed&&<><span className="note">Версия не подтверждена. Сохранение недоступно.</span>
      <button className="btn ghost small" disabled={disabled} onClick={()=>setRefresh(n=>n+1)}>Обновить версию</button></>}
    {history&&<span className="note">{history.sourceActive?'Текущая версия: '+history.currentRevision+'. Будет создана новая версия.':'Исходный расход больше не действует.'}</span>}
    {ready&&!confirm&&<button className="btn small" disabled={disabled||!globalThis.crypto?.randomUUID} onClick={()=>setConfirm(true)}>Сохранить распределение</button>}
    {ready&&confirm&&<><span className="note">Новая версия заменит действующие доли, но не изменит сумму исходного расхода. Возмещение не подтверждается.</span>
      <button className="btn small" disabled={disabled} onClick={save}>Подтвердить сохранение</button>
      <button className="btn ghost small" disabled={disabled} onClick={()=>setConfirm(false)}>Назад</button></>}
  </div>;
}
