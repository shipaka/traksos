import {insuranceGroupProgressView} from './insuranceGroupProgressView.ts';

type Props={
  groupId:string;response:unknown;loading:boolean;error:boolean;
  /** Labels come from the currently authorized garage, not a cached fleet. */
  vehicleLabels:Readonly<Record<string,string>>;
  onRefresh:()=>void;
  /** Opens a separate review form; never sends an insurance request. */
  onPrepare?:(vehicleId:string)=>void;
};

/** Standalone existing-cabinet card. Parent owns live account/group session,
 * request cancellation and capability checks. No network calls here. */
export function InsuranceGroupProgressPanel(p:Props){
  const view=!p.loading&&!p.error?insuranceGroupProgressView(p.groupId,p.response):null;
  return <section className="card stack" aria-label="Групповое страхование">
    <div className="row">
      <b>Групповое страхование</b>
      <button className="btn ghost small" type="button" disabled={p.loading} onClick={p.onRefresh}>Обновить</button>
    </div>
    <span className="note">Для каждой машины — отдельная страховая заявка, предложения и документы.</span>
    {p.loading?<div className="note" role="status">Получаем актуальные статусы…</div>:
      !view?<div className="note" role="alert">Не удалось подтвердить состояние заявок. Обновите данные; повторная отправка пока недоступна.</div>:
      <>
        <b aria-live="polite">Заявок зарегистрировано: {view.created} из {view.total}</b>
        {view.allRequestsCreated?<span className="note">Все заявки созданы. Это не означает, что полисы оформлены или оплачены.</span>:
          <span className="note">Не созданы: {view.notCreated} · Требуют сверки: {view.reconcile} · Недоступны: {view.unavailable}</span>}
        {view.items.map(row=>{
          const name=row.vehicleId&&Object.prototype.hasOwnProperty.call(p.vehicleLabels,row.vehicleId)?p.vehicleLabels[row.vehicleId]:undefined;
          return <article key={row.position} className={'insurance-garage-live stack tone-'+row.tone}>
            <b>{name||'Автомобиль №'+row.position}</b>
            <span>{row.label}</span>
            <span className="note">{row.detail}</span>
            {row.requestId&&<a className="btn ghost small" href={'#/insurance/request/'+row.requestId}>Открыть страховое дело</a>}
            {row.canPrepare&&row.vehicleId&&name&&p.onPrepare&&<button type="button" className="btn small"
              onClick={()=>p.onPrepare?.(row.vehicleId!)}>Проверить анкету</button>}
          </article>;
        })}
      </>}
  </section>;
}
