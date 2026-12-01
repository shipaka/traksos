import {counterpartyContextValid,decodeCounterpartyReview,type CounterpartyReviewContext,type CounterpartyReviewEnvelope} from './counterpartyReviewView.ts';

const coverageLabels={complete:'Полное',partial:'Частичное',unavailable:'Недоступно'} as const;
/** Parent owns live session/grant, time ticks, request lifecycle and refresh.
 * No raw provider errors, document IDs, requisites or payment actions here.
 */
export function CounterpartyReviewPanel({context,envelope,nowMs,pending,busy=pending,onRefresh}:{
  context:CounterpartyReviewContext;envelope:CounterpartyReviewEnvelope|null;nowMs:number;
  pending:boolean;busy?:boolean;onRefresh:()=>void;
}){
  if(!counterpartyContextValid(context,nowMs))return null;
  const data=pending?null:decodeCounterpartyReview(context,envelope,nowMs);
  return <section className="card stack" aria-label="Проверка реквизитов контрагента">
    <div className="between"><b>Проверка реквизитов контрагента</b>
      <button type="button" className="btn ghost small" disabled={busy} onClick={onRefresh}>Обновить проверку</button>
    </div>
    <p className="note">Сравнение с подтверждёнными сведениями. Не разрешает оплату и не изменяет реквизиты.</p>
    {!data?<p role="status">{pending?'Проверяем реквизиты…':'Нет актуального результата. Обновите проверку.'}</p>:<>
      <p className={data.matched?'note':'banner warn'} role="status">
        {data.matched?'Проверенные поля совпадают':'Требуется ручная проверка'}</p>
      <div className="row"><span>Документ: {coverageLabels[data.snapshotCoverage]}</span>
        <span>Подтверждения: {coverageLabels[data.evidenceCoverage]}</span>
        <span>Итоговое покрытие: {coverageLabels[data.coverage]}</span></div>
      <span className="note">Проверено: {new Date(data.asOf).toLocaleString('ru-RU')}</span>
      {data.rows.map(r=><div key={r.label} className="between">
        <div><b>{r.label}</b><div className="note">Подтверждений: {r.evidenceCount}
          {r.latestObservedAt?' · '+new Date(r.latestObservedAt).toLocaleString('ru-RU'):''}</div></div>
        <span className="pill">{r.statusLabel}</span>
      </div>)}
      {!!data.missingHistoricalLabels.length&&<p className="note">В сохранённом документе отсутствуют: {data.missingHistoricalLabels.join(', ')}.</p>}
    </>}
  </section>;
}
