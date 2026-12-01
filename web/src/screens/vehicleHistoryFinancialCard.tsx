import {useState} from 'react';
import {formatCostKopecks} from './fleetCostReportView.ts';
import {visibleHistoryPostings,type PostingDetails,type PostingFilter,type Operation} from './vehicleHistoryPostingView.ts';
import type {TechnicalReport} from './vehicleTechnicalHistoryView.ts';
const labels:Record<PostingFilter,string>={all:'Все операции',payments:'Оплаты',refunds:'Возвраты',outside:'Вне периода работ',unavailable:'Без подтверждённой суммы'};
const coverage={complete:'Все заявленные связи разрешены',partial:'Неполные финансовые данные',unavailable:'Финансовые данные недоступны'};
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
export function PostingAmount({operation:o}:{operation:Operation}){
  if(o.status==='unavailable')return <span className="note">Сумма недоступна, не нулевая.</span>;
  return <div className="stack"><b>{o.movement==='refund'?'Возврат':'Оплата'}: {formatCostKopecks(o.amountKopecks)}</b>
    <span>Проводка: {date(o.postedAtMs)} (МСК)</span>
    {o.outsideWorkPeriod&&<span className="note">Проводка вне периода работ</span>}</div>;
}
export function VehicleHistoryFinancialCard({details,report,openPosting,compare}:{details:PostingDetails;report:TechnicalReport;
  openPosting?:(workKey:string,ref:Operation)=>void;compare?:()=>void}){
  const [filter,setFilter]=useState<PostingFilter>('all'),[shown,setShown]=useState(25);
  const rows=visibleHistoryPostings(details,filter),works=new Map(report.works.map(w=>[w.workKey,w]));
  return <section className="card stack" aria-label="Финансовые операции по работам">
    <b>Расходы по подтверждённым работам</b>
    <span>{coverage[details.coverage]}</span>
    <span className="note">Только связанные проводки, не полная стоимость автомобиля. Суммы не распределены между работой и запчастями; общей суммы и вывода об оплате нет.</span>
    <label>Операции <select value={filter} onChange={e=>{setFilter(e.target.value as PostingFilter);setShown(25);}}>
      {Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    {!rows.length&&<span>В доступных связях нет операций по фильтру.</span>}
    {rows.slice(0,shown).map(({workKey,operation:o})=><div className="stack" key={o.source+':'+o.operationId}>
      <span>{works.get(workKey)?.summary}</span>
      <span className="note">{o.source==='ledger_entries'?'Операция TrakSOS':'Операция СТО'} · {o.operationId}</span>
      <PostingAmount operation={o}/>
      {openPosting&&<button type="button" className="btn ghost small" onClick={()=>openPosting(workKey,o)}>Открыть операцию</button>}
    </div>)}
    {shown<rows.length&&<button type="button" className="btn ghost small" onClick={()=>setShown(n=>n+25)}>Показать ещё</button>}
    {compare&&<button className="btn ghost small" type="button" onClick={compare}>Сравнение расходов по периодам</button>}
  </section>;
}
