import {decodeMileageReport,formatMileageMoney,mileageDelta,mileageReasonLabel,
  mileageRequestKey,validMileageRequest,formatPostedMoney,type MileageRequest,type PostedObservation} from './fleetRepairMileageView.ts';

type Props={enabled:boolean;sessionKey:string;ownerId:string;isCurrent:()=>boolean;
  garage:readonly {id:string;label:string}[];request:MileageRequest|null;
  // Parent must bind the response to the session and exact submitted request.
  response:{sessionKey:string;ownerId:string;requestKey:string;data:unknown}|null};
const distance=(km:number|null)=>km===null?'Нет данных':km.toLocaleString('ru-RU')+' км';
const money=(n:number|null)=>n===null?'Нет данных':formatMileageMoney(n);
const date=(s:string)=>s.split('-').reverse().join('.');
function PostedRegisters({posted}:{posted:PostedObservation}){
  return <div className="stack">
    <span className="note">Наблюдаемые проводки, не полная стоимость ремонта. Без банковской сверки; реестры не складываются.</span>
    {(['technicalOrders','workshop'] as const).map(key=>{
      const r=posted[key];return <div key={key} className="stack">
        <b>{key==='technicalOrders'?'Выездные технические услуги':'СТО — все услуги'}</b>
        {r.count===0?<span className="note">Нет наблюдаемых проводок за период.</span>:<>
          <span>Поступления по учёту: {formatPostedMoney(r.grossKopecks!)}</span>
          <span>Возвраты: {formatPostedMoney(r.refundKopecks!)}</span>
          <span className="note">Учётных движений: {r.count}</span>
        </>}
      </div>;
    })}
  </div>;
}
export function FleetRepairMileagePanel(p:Props){
  if(!p.enabled||!p.isCurrent()||!p.sessionKey||!p.request||
    !validMileageRequest(p.request,p.garage.map(v=>v.id)))return null;
  const raw=p.response;
  if(!raw||raw.sessionKey!==p.sessionKey||raw.ownerId!==p.ownerId||
    raw.requestKey!==mileageRequestKey(p.request))return null;
  const view=decodeMileageReport(raw.data,p.request,p.ownerId);
  if(!view)return <section className="card stack" aria-label="Стоимость ремонта на 1000 км">
    <span role="alert">Не удалось проверить данные о стоимости ремонта. Обновите отчёт.</span>
  </section>;
  const delta=mileageDelta(view);
  return <section className="card stack" aria-label="Стоимость ремонта на 1000 км">
    <b>Стоимость ремонта на 1000 км</b>
    <span className="note">Подтверждённые расходы на ремонт ÷ подтверждённый пробег × 1000. По выбранным машинам, не по всему парку. Даты по Москве, конец периода не включён.</span>
    {view.periods.map(p=><div className="stack" key={p.calendar.from}>
      <b>{date(p.calendar.from)} — до {date(p.calendar.toExclusive)}</b>
      <span>{p.complete?'Все выбранные машины':'Неполная выборка'}: {p.includedCount} из {p.selectedCount}</span>
      <b>{p.kopecksPer1000Km===null?'Расчёт недоступен':money(p.kopecksPer1000Km)+' / 1000 км'}</b>
      {!p.complete&&<span className="note">Итог только по машинам с сопоставимыми данными.</span>}
      {p.includedCount>0&&<span className="note">Учтено: {money(p.includedCostKopecks)} · {distance(p.includedDistanceKm)}</span>}
      {p.rows.map(v=><div className="stack" key={v.vehicleId}>
        <b>{labelFor(v.vehicleId)}</b>
        <span>Пробег: {distance(v.distanceKm)}</span>
        <span>Расходы: {money(v.repairCostKopecks)}</span>
        <span>На 1000 км: {money(v.kopecksPer1000Km)}</span>
        {!v.included&&<span className="note">Не включено: {v.reasons.map(mileageReasonLabel).join('; ')}</span>}
        {v.posted&&<PostedRegisters posted={v.posted}/>}
      </div>)}
    </div>)}
    <span className="note">{delta===null?'Сравнение динамики недоступно: нужна полная выборка в обоих периодах.':
      delta===0?'Стоимость на 1000 км не изменилась.':
      'Разница второго периода к первому: '+(delta>0?'+':'−')+formatMileageMoney(Math.abs(delta))+' / 1000 км.'}</span>
    <span className="note">Показатель не является заключением об исправности ТС или причиной изменения расходов.</span>
  </section>;
  function labelFor(id:string){return p.garage.find(v=>v.id===id)?.label||'Машина';}
}
