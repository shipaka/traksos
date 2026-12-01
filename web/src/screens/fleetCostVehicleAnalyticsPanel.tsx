import {useState} from 'react';
import {formatCostKopecks,type CostReport} from './fleetCostReportView.ts';
import {sortObservedVehicles,observedVehicleMetrics,observedRateDelta,formatVerifiedKilometres,type AnalyticsMetric} from './fleetCostVehicleAnalytics.ts';
type Props={report:CostReport;garage:readonly {id:string;label:string}[]};
export function FleetCostVehicleAnalytics({report,garage}:Props){
  const [period,setPeriod]=useState<0|1>(1),[metric,setMetric]=useState<AnalyticsMetric>('observedKopecks');
  const {rows,unavailable}=sortObservedVehicles(report,period,metric),p=report.periods[period];
  const label=(id:string)=>garage.find(v=>v.id===id)?.label||'Машина';
  return <section className="card stack" aria-label="Сопоставление машин по учтённым операциям">
    <b>Сопоставление выбранных машин</b>
    <span className="note">Только учтённые платежи за вычетом возвратов в реестре заказов. Это не рейтинг полной стоимости обслуживания и не оценка надёжности.</span>
    <label>Период <select value={period} onChange={e=>setPeriod(e.target.value==='0'?0:1)}>
      {report.periods.map((p,i)=><option value={i} key={i}>{p.period.from} — до {p.period.toExclusive}</option>)}</select></label>
    <label>Сортировка <select value={metric} onChange={e=>setMetric(e.target.value==='observedKopecksPerKm'?'observedKopecksPerKm':'observedKopecks')}>
      <option value="observedKopecks">По учтённой сумме</option><option value="observedKopecksPerKm">По учтённым платежам на км</option>
    </select></label>
    {rows.length===0&&<span className="note">Недостаточно данных для выбранного показателя.</span>}
    {rows.map(r=><div className="stack" key={r.vehicleId}><b>{label(r.vehicleId)}</b>
      <span>{formatCostKopecks(r[metric]!)}{metric==='observedKopecksPerKm'?' / км':''}</span>
      {r.distanceMetres!==null&&<span className="note">Подтверждённый пробег: {formatVerifiedKilometres(r.distanceMetres)}</span>}
    </div>)}
    {unavailable.length>0&&<div className="stack"><b>Не включены в сортировку: {unavailable.length}</b>
      <span className="note">{metric==='observedKopecksPerKm'?'Нет подтверждённых операций или положительного пробега за этот период.':'Нет учтённых операций; это не нулевые расходы.'}</span>
      {unavailable.map(id=><span key={id}>{label(id)}</span>)}
    </div>}
  </section>;
}
export function FleetCostVehicleDistance({report,vehicleId}:{report:CostReport;vehicleId:string}){
  const rows=([0,1] as const).map(i=>observedVehicleMetrics(report,i,vehicleId)),delta=observedRateDelta(report,vehicleId);
  return <div className="stack"><b>Учтённые платежи на километр</b>
    {rows.map((r,i)=><div className="stack" key={i}>
      <span>{i===0?'Первый период':'Второй период'}</span>
      <span>{r.distanceMetres===null?'Подтверждённый пробег недоступен':formatVerifiedKilometres(r.distanceMetres)}</span>
      <span>{r.observedKopecksPerKm===null?'Показатель недоступен':formatCostKopecks(r.observedKopecksPerKm)+' / км'}</span>
    </div>)}
    {delta!==null&&<span>Разница округлённых показателей: {delta==='0'||delta.startsWith('-')?'':'+'}{formatCostKopecks(delta)} / км</span>}
    <span className="note">Полная стоимость километра недоступна: расходы покрыты частично. Возвраты могут дать отрицательное значение.</span>
  </div>;
}
