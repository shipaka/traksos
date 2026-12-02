import { SERVICES } from '../dict.ts';

type Counts={total:number;dispatched:number;awaitingOwner:number;cancelled:number;completed:number;other:number;
  absence:{not_connected:number;temporarily_unavailable:number;no_response:number;offers_withdrawn:number;unknown:number}};
type Cohort={counts:Counts|null;reason:string};
type Flag={state:string;recordedAbsences:number|null};
type History={expectedBuckets:number;observedBuckets:number;unavailableBuckets:number;missingBuckets:number;zeroNearbyBuckets:number;
  minNearby:number|null;maxNearby:number|null;meanNearby:number|null};
export type RegionalDemandReport={
  coverage:'partial';asOf:string;region:string;zone:string;service:string;pointId:string;
  demand:{day:Cohort;night:Cohort};
  supply:{scope:'fixed_point_all_hours';history:History|null};
  review:{day:Flag;night:Flag;pointHistory:{state:string;incomplete:boolean};regionalAdequacy:'not_assessed';regionalShortage:'not_confirmed'};
  configuration:{scopeId:string;radiusKm:number;cadenceSeconds:number;brand:string|null;groupTrip:boolean;cargo:string|null;
    maxLocationAgeMs:number;cashDebtLimit:number;review:{minRecordedAbsences:number;minObservedBuckets:number;minZeroNearbyBuckets:number}};
};
const number=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?
  value.toLocaleString('ru-RU',{maximumFractionDigits:2}):'Нет данных';
const flagText:Record<string,string>={
  review_recorded_absences:'Проверить зарегистрированные причины отсутствия исполнителя',
  review_zero_point_samples:'Проверить наблюдения без подходящих исполнителей рядом',
  below_review_threshold:'Порог проверки не достигнут — достаточность не оценена',
  insufficient_samples:'Недостаточно наблюдений',
  unavailable:'Данные недоступны',
};
function FlagText({state}:{state:string}){
  return <p className="note">{flagText[state]??'Статус проверки неизвестен'}</p>;
}
function Metric({label,value}:{label:string;value:number|null|undefined}){
  return <div><span>{label}: </span><b>{number(value)}</b></div>;
}
function Shift({label,cohort,flag}:{label:string;cohort:Cohort;flag:Flag}){
  const c=cohort.counts;
  return <section className="card stack" aria-label={label}>
    <h3>{label}</h3>
    <FlagText state={flag.state}/>
    {!c?<p className="note">{cohort.reason==='cohort_limit'?'Слишком много заявок для одного отчёта. Сократите период.':'Данные по заявкам недоступны.'}</p>:<>
      <Metric label="Создано заявок" value={c.total}/>
      <Metric label="Запущен поиск" value={c.dispatched}/>
      <Metric label="Ожидают владельца" value={c.awaitingOwner}/>
      <Metric label="Завершены" value={c.completed}/>
      <Metric label="Отменены" value={c.cancelled}/>
      <Metric label="Другие состояния" value={c.other}/>
      <h4>Текущий статус «Нет исполнителя»</h4>
      <Metric label="Не подключены" value={c.absence.not_connected}/>
      <Metric label="Временно недоступны" value={c.absence.temporarily_unavailable}/>
      <Metric label="Нет ответа" value={c.absence.no_response}/>
      <Metric label="Предложения отозваны" value={c.absence.offers_withdrawn}/>
      <Metric label="Причина неизвестна" value={c.absence.unknown}/>
      {c.total===0&&<p className="note">Зафиксированных заявок нет. Это не доказывает отсутствие спроса.</p>}
    </>}
  </section>;
}
// Presentation only: caller must supply an authorized, validated, current report.
// No requests, cached identity, navigation or autonomous conclusions here.
export function AdminRegionalDemandReport({report:r}:{report:RegionalDemandReport}){
  const h=r.supply.history;
  const cfg=r.configuration;
  const region=r.region==='spb'?'Санкт-Петербург':r.region==='lo'?'Ленинградская область':r.region;
  const asOf=new Date(r.asOf);
  return <section className="stack" aria-label="Отчёт развития регионов">
    <h2>{region} · {SERVICES[r.service]?.name??r.service}</h2>
    <p className="note">Зона: {r.zone}. Контрольная точка: {r.pointId}. Снимок на {Number.isFinite(+asOf)?asOf.toISOString():'неизвестное время'} (UTC).</p>
    <div className="banner warn" role="status">Частичные данные. Дефицит в регионе не подтверждён; достаточность исполнителей не оценена.</div>
    <p className="note">Заявки сгруппированы по времени их создания и сохранённому признаку смены; показаны текущие состояния, а не исторические итоги.</p>
    <div className="grid2">
      <Shift label="Дневные заявки" cohort={r.demand.day} flag={r.review.day}/>
      <Shift label="Ночные заявки" cohort={r.demand.night} flag={r.review.night}/>
    </div>
    <section className="card stack" aria-label="Наблюдения контрольной точки">
      <h3>Контрольная точка — все часы</h3>
      <p className="note">Радиус: {number(cfg.radiusKm)} км. Интервал: {number(cfg.cadenceSeconds/60)} мин. Марка: {cfg.brand??'Не ограничена'}; групповой выезд: {cfg.groupTrip?'Да':'Нет'}; груз: {cfg.cargo??'Не ограничен'}. Допустимый возраст координат: {number(cfg.maxLocationAgeMs/60000)} мин.</p>
      <FlagText state={r.review.pointHistory.state}/>
      {r.review.pointHistory.incomplete&&<p className="note">Часть наблюдений отсутствует или недоступна.</p>}
      {!h?<p className="note">История точки недоступна.</p>:<>
        <Metric label="Ожидалось интервалов" value={h.expectedBuckets}/>
        <Metric label="Получено наблюдений" value={h.observedBuckets}/>
        <Metric label="Пропущено интервалов" value={h.missingBuckets}/>
        <Metric label="Недоступных наблюдений" value={h.unavailableBuckets}/>
        <Metric label="Наблюдений с нулём подходящих рядом" value={h.zeroNearbyBuckets}/>
        {h.observedBuckets>0?<><Metric label="Минимум рядом" value={h.minNearby}/><Metric label="Максимум рядом" value={h.maxNearby}/><Metric label="Среднее по наблюдениям" value={h.meanNearby}/></>:<p className="note">Нет измерений численности рядом. Нулевой показатель не рассчитан.</p>}
      </>}
      <p className="note">Порог проверки: от {number(cfg.review.minObservedBuckets)} наблюдений, из них от {number(cfg.review.minZeroNearbyBuckets)} с нулём рядом. По заявкам: от {number(cfg.review.minRecordedAbsences)} зарегистрированных причин отсутствия.</p>
    </section>
    <p className="note">Ограничения: одна точка не описывает регион; наблюдения не разделены по сменам; исторические тестовые заявки могут быть не полностью отделены; интерес гостей и соблюдение сроков обслуживания не измерены. Требуется ручная проверка перед привлечением мастеров.</p>
  </section>;
}
