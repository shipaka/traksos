import {useEffect} from 'react';
import {PlatformStaffLedgerDailyChart} from './PlatformStaffLedgerDailyChart.tsx';
import {get} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {ledgerRub} from './platformStaffLedgerView.ts';
import {dailyLedgerWindows,decodeStaffLedgerDaily,type DailyLedgerWindow} from './platformStaffLedgerDailyView.ts';

const labels:Record<DailyLedgerWindow,string>={'7d':'7 завершённых дней','30d':'30 завершённых дней',month:'Предыдущий месяц'};
export function PlatformStaffLedgerDailyPanel({root,id,window,onWindow,onFailure}:{root:string;id:string;window:DailyLedgerWindow|null;onWindow:(value:DailyLedgerWindow|null)=>void;onFailure:()=>void}){
  return <section className="card stack"><h3>Динамика проводок по дням (МСК)</h3>
    <p className="note">Завершённые календарные дни по московскому времени. Сегодняшний день не включён.</p>
    <div className="row" style={{flexWrap:'wrap'}}>{dailyLedgerWindows.map(w=><button key={w} type="button" className="btn ghost" aria-pressed={window===w} onClick={()=>onWindow(w)}>{labels[w]}</button>)}
      {window&&<button type="button" className="btn ghost" onClick={()=>onWindow(null)}>Скрыть отчёт</button>}
    </div>
    {window&&<DailyReport key={window} root={root} id={id} window={window} onFailure={onFailure}/>}
  </section>;
}
function DailyReport({root,id,window,onFailure}:{root:string;id:string;window:DailyLedgerWindow;onFailure:()=>void}){
  const path=root+'/'+encodeURIComponent(id)+'/report/accountant/ledger-daily/'+window;
  const read=usePrivateRead(async()=>decodeStaffLedgerDaily(await get<unknown>(path),window),path);
  useEffect(()=>{if(read.error)onFailure();},[read.error,onFailure]);
  return <div className="stack">
    <button type="button" className="btn ghost" disabled={read.loading} onClick={()=>void read.reload()}>Обновить</button>
    {read.loading?<p role="status">Загружаем дневные данные…</p>:read.error?<p role="alert">{read.error}</p>:read.data&&<>
      <p className="note">Период МСК: {read.data.period.from} — {read.data.period.to} (не включая).</p>
      <div className="row" style={{flexWrap:'wrap'}}>
        <div className="card"><small>Проводок за период</small><h3>{read.data.totals.entries}</h3></div>
        <div className="card"><small>Дней с записями</small><h3>{read.data.totals.daysWithEntries} из {read.data.rows.length}</h3></div>
        <div className="card"><small>Сумма по счёту платформы</small><h3>{ledgerRub(read.data.totals.platformNet)}</h3></div>
      </div>
      {read.data.totals.entries==='0'&&<p className="empty">В реестре за этот период записей нет.</p>}
      <PlatformStaffLedgerDailyChart rows={read.data.rows}/>
      <div style={{overflowX:'auto'}}><table style={{width:'100%',whiteSpace:'nowrap'}}><caption>Дневные суммы проводок</caption>
        <thead><tr><th scope="col">Дата МСК</th><th scope="col">Записей</th><th scope="col">Плюс</th><th scope="col">Минус (модуль)</th><th scope="col">Итого</th><th scope="col">Счёт платформы</th></tr></thead>
        <tbody>{read.data.rows.map(row=><tr key={row.day}><td>{row.day}</td><td>{row.entries}</td><td>{ledgerRub(row.positive)}</td><td>{ledgerRub(row.negative)}</td><td>{ledgerRub(row.net)}</td><td>{ledgerRub(row.platformNet)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Всего</th><td>{read.data.totals.entries}</td><td>{ledgerRub(read.data.totals.positive)}</td><td>{ledgerRub(read.data.totals.negative)}</td><td>{ledgerRub(read.data.totals.net)}</td><td>{ledgerRub(read.data.totals.platformNet)}</td></tr></tfoot>
      </table></div>
      <p className="note">Нулевой день означает отсутствие записей в данном реестре, а не подтверждённое отсутствие денежных операций. Внешняя полнота не проверена. Сумма по счёту платформы не равна выручке, прибыли или банковскому остатку.</p>
    </>}
  </div>;
}
