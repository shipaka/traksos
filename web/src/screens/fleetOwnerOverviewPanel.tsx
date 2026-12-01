import type {decodeTechnicalWorkspace} from './fleetTechnicalWorkspaceView.ts';
type Report=NonNullable<ReturnType<typeof decodeTechnicalWorkspace>>;
const hrs=(ms:number)=>(ms/3600000).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ТС·ч';
const money=(s:string)=>{const n=BigInt(s),a=n<0n?-n:n;return (n<0n?'−':'')+(a/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,' ')+','+(a%100n).toString().padStart(2,'0')+' ₽';};
export function FleetOwnerOverviewPanel({report,openCosts}:{report:Report;openCosts?:()=>void}){
  if(report.audience!=='owner'||!report.ownerOverview)return null;
  const {repairs:r,downtime:d,financial:f}=report.ownerOverview;
  return <section className="card stack" aria-label="Сводка владельца автопарка">
    <b>Сводка владельца</b>
    <span className="note">Текущий состав и задачи — на момент среза. Историческая готовность и причины простоев — за выбранный период, по историческому составу. Показатели не складываются.</span>
    <span>ТС в доступном составе: {report.vehicles?.observedCount??'Нет данных'}{report.vehicles?.complete===false?' (неполный состав)':''}</span>
    <span>Критические неисправности: {report.defects?.observedCritical??'Нет данных'}{report.defects?.complete===false?' (неполные данные)':''}</span>
    <span>Просроченные задачи ТО: {report.planning?.observedOverdue??'Нет данных'}{report.planning?.complete===false?' (неполные данные)':''}</span>
    <b>Внутренние ремонты текущего состава</b>
    {r?<><span>Запланировано: {r.planned} · В работе: {r.inProgress}</span>
      <span>Ожидают подтверждения: {r.awaitingConfirmation} · Просрочено: {r.overdue}</span>
      <span>ТС с активными работами: {r.affectedVehicles}</span>
      {r.confirmedInPeriod!==null&&<span>Подтверждённые работы, завершённые в периоде: {r.confirmedInPeriod}</span>}
      {!r.complete&&<span className="note">Неполное покрытие ремонтов.</span>}</>:<span>Реестр работ недоступен.</span>}
    <b>Готовность и простой</b>
    {report.readiness?<><span>Готовность по известному времени: {report.readiness.readinessPct===null?'Нет данных':report.readiness.readinessPct+'%'}</span>
      <span>Покрытие: {report.readiness.coveragePct===null?'Нет данных':report.readiness.coveragePct+'%'}</span>
      <span>Подтверждённый простой: {hrs(report.readiness.downMs)} · Неизвестное время: {hrs(report.readiness.unknownMs)}</span></>:<span>Готовность недоступна.</span>}
    {d?<><span>Подтверждённые причины простоя</span>
      {d.causes.map(c=><span key={c.causeKey}>{c.causeLabel}: {hrs(c.durationMs)}</span>)}
      <span>Без установленной причины: {hrs(d.unclassifiedMs)} · Неоднозначные: {hrs(d.ambiguousMs)}</span>
      {(!d.causeCoverageComplete||d.more)&&<span className="note">Показаны только доступные причины, до 10 позиций.</span>}</>:<span>Причины простоя недоступны.</span>}
    <b>Финансовые операции текущего состава за период</b>
    {f&&f.observedKopecks!==null?<><span>{f.coverage==='complete'?'Подтверждённые расходы':'Учтённые операции'}: {money(f.observedKopecks)}</span>
      <span>Операций: {f.movementCount}</span>{f.coverage!=='complete'&&<span className="note">Это неполные расходы.</span>}</>:<span>Сумма недоступна; это не нулевые расходы.</span>}
    {openCosts&&<button type="button" className="btn ghost small" onClick={openCosts}>Подробный отчёт расходов</button>}
    <span className="note">Сводка не оценивает безопасность, надёжность или прибыльность автомобиля.</span>
  </section>;
}
