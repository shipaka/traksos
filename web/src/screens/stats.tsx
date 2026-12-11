// Статистика площадки: цели первых трёх месяцев из плана запуска — плитками, заявки по дням — графиком.

import { useState } from 'react';
import { fillAdminStatsDays, formatAdminStatsMsk, adminAverageCheck, type AdminStatsDay } from './adminStatsPresentation20261209.ts';
import { statsMaximum,validStatsNumbers } from './adminOfferStatsQa20261210.ts';
import { get, getToken, rub } from '../api.ts';
import { SERVICES } from '../dict.ts';
import {zoneDemandLabel,sortZoneDemand,validIncidentCounts} from './adminReportPresentation20261209.ts';
import { useLoad, useMe, Loading } from '../ui.tsx';

const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const STAGE: Record<string, string> = {
  searching: 'В поиске', accepted: 'После принятия', en_route_first_half: 'В пути, первая половина', en_route_second_half: 'В пути, вторая половина',
  arrived: 'На месте', performer_fault: 'По вине исполнителя',
};

// Remember presentation choices only, in memory, for this authenticated session.
let preferences:{owner:string;token:string;days:number;table:boolean|null}|null=null;
export function Stats(){
  const {me}=useMe(),token=getToken();
  if(!me||!token){preferences=null;return null;}
  if(preferences&&(preferences.owner!==me.id||preferences.token!==token))preferences=null;
  return <StatsForSession key={JSON.stringify([me.id,token])} owner={me.id} token={token}/>;
}
function StatsForSession({owner,token}:{owner:string;token:string}){
  const [days, setDays] = useState(preferences?.days??30);
  const [tablePreference,setTablePreference]=useState<boolean|null>(preferences?.table??null);
  const remember=(nextDays:number,table:boolean|null)=>{if(getToken()===token)preferences={owner,token,days:nextDays,table};};
  const s = useLoad(async () => ({ownerId:owner,days,payload:await get(`/api/admin/stats?days=${days}`)}), [owner,days]);
  const d = !s.error&&getToken()===token&&s.data?.ownerId===owner&&s.data.days===days&&s.data.payload?.days===days?s.data.payload:null;
  const asTable=tablePreference??days===90;
  const totals=validStatsNumbers(d?.totals,['created','sos','night','completed','no_performer']);
  const rates=validStatsNumbers(d?.rates,['completion','noPerformer','accepted5min','repeat'],['completion','noPerformer','accepted5min','repeat']);
  const speed=validStatsNumbers(d?.speed,['acceptMedianMin'],['acceptMedianMin']);
  const money=validStatsNumbers(d?.money,['platform_income','refunds']);
  const people=validStatsNumbers(d?.people,['performers_approved','performers_online','verification_queue','companies','new_users','support_open']);
  const missing=(label:string)=><div className="card stack" role="status"><b>{label}</b><span>Данные раздела не подтверждены.</span><button type="button" className="btn ghost small" onClick={()=>void s.reload()}>Повторить чтение</button></div>;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="scroll-x">{[7, 30, 90].map((n) => <button key={n} className="chip" aria-pressed={days === n} onClick={() => {setDays(n);remember(n,tablePreference);}}>{n} дней</button>)}</div>

      {!d?<div className="stack"><Loading error={s.error||((s.data?.days===days&&s.data?.ownerId===owner)?'Ответ не соответствует выбранному периоду.':null)}/><button type="button" className="btn ghost" onClick={()=>void s.reload()}>Повторить загрузку за {days} дней</button></div>:<>
      <span className="note">С {formatAdminStatsMsk(d.since)} · снимок на {formatAdminStatsMsk(d.asOf)}. Скользящий период; крайние календарные дни МСК могут быть неполными.</span>
      <div className="tiles">
        {totals?<Tile label="Заявок (по дате создания)" value={String(d.totals.created)} hint={`SOS ${d.totals.sos} · ночью ${d.totals.night}`} />:missing('Заявки')}
        {rates?<><Tile label="Дошли до конца" value={pct(d.rates.completion)} hint={totals?`${d.totals.completed} из закрытых`:'Число не подтверждено'} />
        <Tile label="Никто не взял" value={pct(d.rates.noPerformer)} hint={totals?`${d.totals.no_performer} заявок`:'Число не подтверждено'} warn={(d.rates.noPerformer ?? 0) > 0.2} />
        <Tile label="Приняты в 5 минут среди принятых" value={pct(d.rates.accepted5min)} hint={speed&&d.speed.acceptMedianMin != null ? `медиана ${d.speed.acceptMedianMin} мин` : 'нет подтверждённых данных о медиане'} />
        <Tile label="Вернулись повторно" value={pct(d.rates.repeat)} hint="цель: 15% → 35%" /></>:missing('Показатели долей')}
        {money?<Tile label="Доход площадки" value={rub(d.money.platform_income)} hint={d.money.refunds ? `возвраты ${rub(d.money.refunds)}` : 'возвратов нет'} />:missing('Доход площадки')}
      </div>

      <div className="card">
        <b>Заявок в день</b>
        {Array.isArray(d.byDay)&&d.byDay.every((r:any)=>r&&typeof r.day==='string'&&validStatsNumbers(r,['created','completed','no_performer']))?<DayBars rows={d.byDay} since={d.since} asOf={d.asOf} asTable={asTable} setAsTable={v=>{setTablePreference(v);remember(days,v);}} />:missing('Динамика заявок')}
      </div>

      {people?<div className="card">
        <b>Люди: текущий снимок, новые пользователи за период</b>
        <div className="sum"><span>Исполнителей проверено</span><span>{d.people.performers_approved}</span></div>
        <div className="sum"><span>Сейчас на линии</span><span>{d.people.performers_online}</span></div>
        <div className="sum"><span>Ждут проверки</span><span>{d.people.verification_queue}</span></div>
        <div className="sum"><span>Компаний с ИНН</span><span>{d.people.companies}</span></div>
        <div className="sum"><span>Новых пользователей</span><span>{d.people.new_users}</span></div>
        <div className="sum"><span>Открытых обращений</span><span>{d.people.support_open}</span></div>
      </div>:missing('Люди')}

      {validIncidentCounts(d.incidents)?<div className="card stack"><b>Случаи и этапы</b><div className="sum"><span>Уникальные случаи</span><span>{d.incidents.total}</span></div><div className="sum"><span>Многоэтапные случаи</span><span>{d.incidents.multistage}</span></div><div className="sum"><span>Этапы</span><span>{d.incidents.stages}</span></div><p className="note">Ремонт, эвакуация и СТО одного случая могут образовывать несколько этапов.</p></div>:<p className="note">Счётчики случаев и этапов недоступны.</p>}
      <p className="note">По услугам считаются отдельные заявки/этапы, не уникальные случаи.</p>
      {Array.isArray(d.byService)?<Table title="По услугам · по дате создания" head={['Услуга', 'Заявок', 'Готово', 'Средний чек']}
        rows={d.byService.map((r: any) => [SERVICES[r.service]?.name ?? r.service, r.created, r.completed, adminAverageCheck(r.avg_check,r.completed,rub)])} />:missing('По услугам')}
      {Array.isArray(d.zones)?<Table title="Незакрытый спрос по зонам (сначала больше отказов)" head={['Зона', 'Заявок', 'Никто не взял']}
        rows={sortZoneDemand(d.zones).map(r => [zoneDemandLabel(r.zone_id), r.created, r.no_performer])} />:missing('Спрос по зонам')}
      {Array.isArray(d.brands)?<Table title="Спрос по маркам" head={['Машина', 'Заявок', 'Никто не взял', 'Средний год']}
        rows={d.brands.map((r: any) => [`${r.brand}${r.model ? ' ' + r.model : ''}`, r.created, r.no_performer, r.avg_year ?? '—'])} />:missing('Спрос по маркам')}
      {Array.isArray(d.cancels)?<Table title="Отмены по этапам" head={['Этап', 'Отмен']} rows={d.cancels.map((r: any) => [STAGE[r.stage] ?? r.stage, r.n])} />:missing('Отмены')}
      {Array.isArray(d.top)?<Table title="Лучшие исполнители · по дате завершения" head={['Кто', 'Завершённых заявок', 'Оборот']}
        rows={d.top.map((r: any) => [<a href={`#/admin/user/${r.id}`}>{r.name ?? '—'}{r.rating ? ` ★${r.rating.toFixed(1)}` : ''}</a>, r.completed, rub(r.turnover)])} />:missing('Лучшие исполнители')}
      </>}
    </div>
  );
}

function Tile({ label, value, hint, warn }: { label: string; value: string; hint: string; warn?: boolean }) {
  return (
    <div className="card tile">
      <span className="label">{label}</span>
      <b className="tile-value" style={warn ? { color: 'var(--warn)' } : undefined}>{value}</b>
      <span className="note">{hint}</span>
    </div>
  );
}

/** Столбики по дням: высота — все заявки; подсказка — сколько готово и сколько «никто не взял» */
function DayBars({rows:raw,since,asOf,asTable,setAsTable}:{rows:AdminStatsDay[];since:unknown;asOf:unknown;asTable:boolean;setAsTable:(v:boolean)=>void}) {
  const [selected,setSelected]=useState<string>('');
  const filled=fillAdminStatsDays(raw,since,asOf);
  const rows=filled??raw;
  const table=asTable||filled===null;
  if (!rows.length) return <div className="empty">За период заявок не было</div>;
  const hover=rows.findIndex(r=>r.day===selected);
  const max = statsMaximum(rows);
  const H = 140, gap = 2, W = 100 / rows.length;
  const h = hover>=0 ? rows[hover] : null;
  const fmt = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short',timeZone:'Europe/Moscow' });
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="between"><button className="chip" aria-pressed={table} disabled={filled===null} onClick={()=>setAsTable(!asTable)}>{table?'Графиком':'Таблицей'}</button><span className="note">Даты по МСК</span></div>
      {filled===null&&<span className="note">Границы периода не подтверждены: показываем фактические даты таблицей без заполнения пропусков.</span>}
      {!table&&<label className="stack">Выберите день<select className="field" value={h?.day??''} onChange={e=>setSelected(e.target.value)}><option value="">Выберите дату</option>{rows.map(r=><option key={r.day} value={r.day}>{fmt(r.day)} · {r.created} заявок</option>)}</select></label>}
      <div className="note" role="status" style={{ minHeight: 18 }}>{!table&&h ? `${fmt(h.day)}: ${h.created} заявок · готово ${h.completed} · никто не взял ${h.no_performer}` : `Максимум ${max} в день${table?'':' · выберите дату или нажмите на столбик'}`}</div>
      {!table ? (
        <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" width="100%" height={H} role="img" aria-label="Заявок в день" >
          {[0.5, 1].map((k) => <line key={k} x1="0" x2="100" y1={H - (H - 4) * k} y2={H - (H - 4) * k} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
          {rows.map((r, i) => {
            const bh = ((H - 4) * r.created) / Math.max(max,1);
            return (
              <g key={r.day} onMouseEnter={() => setSelected(r.day)} onClick={() => setSelected(r.day)} style={{ cursor: 'pointer' }}>
                <rect x={i * W} y={0} width={W} height={H} fill="transparent" />
                <rect x={i * W + gap / 4} y={H - bh} width={Math.max(0.5, W - gap / 2)} height={bh} rx="0.6"
                  fill="var(--accent)" opacity={hover < 0 || hover === i ? 1 : 0.45} />
              </g>
            );
          })}
        </svg>
      ) : (
        <Table title="" head={['День', 'Заявок', 'Готово', 'Никто не взял']} rows={rows.map((r) => [fmt(r.day), r.created, r.completed, r.no_performer])} />
      )}
      <div className="between note"><span>{fmt(rows[0].day)}</span><span>{fmt(rows[rows.length - 1].day)}</span></div>
    </div>
  );
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: any[][] }) {
  if (!rows.length) return title ? <div className="card"><b>{title}</b><span className="note">Нет данных за период</span></div> : null;
  return (
    <div className={title ? 'card' : ''}>
      {title && <b>{title}</b>}
      <table className="tbl">
        <thead><tr>{head.map((h, i) => <th key={h} style={{ textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={{ textAlign: j ? 'right' : 'left' }}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
