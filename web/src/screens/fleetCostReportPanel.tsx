import {FleetCostVehicleAnalytics,FleetCostVehicleDistance} from './fleetCostVehicleAnalyticsPanel.tsx';
import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeCostReport,formatCostKopecks,validCostRequest,type CostRequest,type CostReport,type CostVehicle} from './fleetCostReportView.ts';

import {fleetCostObservedDelta} from './fleetCostObservedDelta.ts';

type Props={enabled:boolean;sessionKey:string;ownerId:string;isCurrent:()=>boolean;
  garage:readonly {id:string;label:string}[];request:CostRequest|null;
  loadReport:(request:CostRequest)=>Promise<unknown>;loadOnMount?:boolean;onBusyChange?:(busy:boolean)=>void};
const scope=(p:Props)=>JSON.stringify([p.sessionKey,p.ownerId,p.request,p.garage.map(v=>v.id).sort()]);
// Parent supplies live capability, current owner and selected request; no implicit
// network calls, persistence or financial action.
export function FleetCostReportPanel(p:Props){
  if(!p.enabled||!p.isCurrent()||!p.request||
    !validCostRequest(p.request,p.garage.map(v=>v.id)))return null;
  return <CostSession key={scope(p)} {...p} request={p.request}/>;
}
function CostSession(p:Props&{request:CostRequest}){
  const latest=useRef<Props>(p);latest.current=p;
  const token=useRef(getToken()),initialScope=useRef(scope(p)),alive=useRef(false),invalid=useRef(false),lock=useRef(false);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [report,setReport]=useState<CostReport|null>(null);
  const current=()=>alive.current&&!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&scope(latest.current)===initialScope.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{invalid.current=true;setHidden(true);setReport(null);};
    window.addEventListener('traksos-auth-external-change',hide);
    window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const load=async()=>{
    if(lock.current||!current())return;
    lock.current=true;setBusy(true);latest.current.onBusyChange?.(true);setFailed(false);setReport(null);
    const request:CostRequest={vehicleIds:[...p.request.vehicleIds],
      periods:[{...p.request.periods[0]},{...p.request.periods[1]}]};
    try{
      const raw=await latest.current.loadReport(request);
      if(!current())return;
      const decoded=decodeCostReport(raw,request,p.ownerId);
      if(!decoded)throw Error('invalid_cost_report');
      setReport(decoded);
    }catch{if(current())setFailed(true);}
    finally{lock.current=false;if(current()){setBusy(false);latest.current.onBusyChange?.(false);}}
  };
  // Only an explicitly submitted parent selection opts in to initial loading.
  // The synchronous lock prevents duplicate requests during StrictMode effect replay.
  useEffect(()=>{if(p.loadOnMount)void load();},[]);
  if(hidden||invalid.current||!token.current||token.current!==getToken()||!p.isCurrent())return null;
  return <section className="card stack" aria-label="Сравнение расходов">
    <b>Сравнение расходов по машинам</b>
    <span className="note">Только учтённые в реестре заказов платежи и возвраты. Это неполные данные, не банковская сверка и не общие расходы автопарка. Даты по Москве; конец периода не включён.</span>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{report?'Обновить отчёт':'Показать отчёт'}</button>
    {busy&&<span role="status">Загрузка…</span>}
    {failed&&<span role="alert">Не удалось проверить отчёт. Проверьте доступ и повторите запрос.</span>}
    {report&&<FleetCostVehicleAnalytics report={report} garage={p.garage}/>}
    {report&&p.request.vehicleIds.map(id=><div className="stack" key={id}>
      <b>{p.garage.find(v=>v.id===id)?.label||'Машина'}</b>
      {report.periods.map((period,i)=><div className="stack" key={i}>
        <span>{period.period.from} — до {period.period.toExclusive} (не включительно)</span>
        <CostMovementList value={period.vehicles.find(v=>v.vehicleId===id)!}/>
      </div>)}
      <CostObservedDelta report={report} vehicleId={id}/>
      {report.distance&&<FleetCostVehicleDistance report={report} vehicleId={id}/>}
      <span className="note">Полные расходы и обязательства недоступны. Вывод о надёжности машины по этим данным не делается.</span>
    </div>)}
  </section>;
}
function CostObservedDelta({report,vehicleId}:{report:CostReport;vehicleId:string}){
  const delta=fleetCostObservedDelta(report,vehicleId);
  return delta===null?<span className="note">Разница не рассчитана: недостаточно учтённых операций для сопоставления.</span>:
    <div className="stack">
      <b>Разница учтённых операций: {delta==='0'||delta.startsWith('-')?'':'+'}{formatCostKopecks(delta)}</b>
      <span className="note">Второй период минус первый, только платежи и возвраты в реестре заказов. Не изменение общих расходов.</span>
    </div>;
}
function CostMovementList({value}:{value:CostVehicle}){
  const [limit,setLimit]=useState(0);
  return <div className="stack">
    {value.movements.length?<b>Учтено: {formatCostKopecks(value.observedKopecks)}</b>:
      <span className="note">Учтённых операций нет. Это не означает отсутствие расходов.</span>}
    {value.movements.length>0&&<button type="button" className="btn ghost small" aria-expanded={limit>0}
      onClick={()=>setLimit(limit?0:50)}>{limit?'Скрыть операции':'Операции ('+value.movements.length+')'}</button>}
    {limit>0&&<ul>{value.movements.slice(0,limit).map(m=><li key={m.operationId}>
      {m.date} · {m.amountKopecks.startsWith('-')?'Возврат':'Платёж'} · {formatCostKopecks(m.amountKopecks)}
      <span className="note"> · запись {m.operationId}</span>
    </li>)}</ul>}
    {limit>0&&limit<value.movements.length&&<button className="btn ghost small" type="button" onClick={()=>setLimit(limit+50)}>Показать ещё</button>}
  </div>;
}
