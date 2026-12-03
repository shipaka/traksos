import {useCallback,useEffect,useState} from 'react';
import {get} from '../api.ts';
import {PlatformStaffLedgerDailyPanel} from './PlatformStaffLedgerDailyPanel.tsx';
import type {StaffLedgerMemory,LedgerPreferences} from './platformStaffLedgerMemory.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {decodeStaffLedger,ledgerAccounts,ledgerRub,type LedgerAccount,type LedgerKind} from './platformStaffLedgerView.ts';
const accounts:Record<LedgerAccount,string>={client:'Клиент',platform:'Платформа',performer:'Исполнитель',payout:'Выплаты',provider_fee:'Комиссия провайдера',other:'Прочие счета'};
const kinds:Record<LedgerKind,string>={payment:'Оплата',earning:'Начисление исполнителю',fee:'Сбор',commission:'Комиссия',payout:'Выплата',refund:'Возврат',cash_commission:'Комиссия наличных',cash_commission_paid:'Погашение комиссии наличных',adjustment:'Корректировка',other:'Прочие операции'};
export function PlatformStaffLedgerPanel({root,id,generation,memory}:{root:string;id:string;generation:number;memory:StaffLedgerMemory}){
  const [preferences,setPreferences]=useState(()=>memory.read(generation,id));
  const change=(next:LedgerPreferences)=>{if(memory.write(generation,id,next))setPreferences(memory.read(generation,id));};
  const {open,account,window}=preferences;
  const onFailure=useCallback(()=>memory.forget(generation,id),[memory,generation,id]);
  return <section className="card stack"><h3>Детализация финансового реестра</h3>
    <p className="note">Разбивка по счетам и видам проводок за предыдущий полный месяц UTC. Только чтение.</p>
    <button type="button" className="btn ghost" aria-expanded={open} onClick={()=>change({...preferences,open:!open})}>{open?'Скрыть детализацию':'Открыть детализацию'}</button>
    {open&&<LedgerDetails root={root} id={id} account={account} onAccount={account=>change({...preferences,account})} onFailure={onFailure}/>}
    <PlatformStaffLedgerDailyPanel root={root} id={id} window={window} onWindow={window=>change({...preferences,window})} onFailure={onFailure}/>
  </section>;
}
function LedgerDetails({root,id,account,onAccount,onFailure}:{root:string;id:string;account:LedgerAccount|'all';onAccount:(value:LedgerAccount|'all')=>void;onFailure:()=>void}){
  const path=root+'/'+encodeURIComponent(id)+'/report/accountant/ledger';
  const read=usePrivateRead(async()=>decodeStaffLedger(await get<unknown>(path)),path);
  useEffect(()=>{if(read.error)onFailure();},[read.error,onFailure]);
  return <div className="stack">
    <button type="button" className="btn ghost" disabled={read.loading} onClick={()=>void read.reload()}>Обновить детализацию</button>
    {read.loading?<p role="status">Загружаем проводки…</p>:read.error?<p role="alert">{read.error}</p>:read.data&&<>
      <p className="note">Период: {read.data.period.from} — {read.data.period.to} (не включая).</p>
      <div className="row" style={{flexWrap:'wrap'}}>
        <div className="card"><small>Всего записей</small><h3>{read.data.totals.entries}</h3></div>
        <div className="card"><small>Положительные суммы</small><h3>{ledgerRub(read.data.totals.positive)}</h3></div>
        <div className="card"><small>Отрицательные суммы (модуль)</small><h3>{ledgerRub(read.data.totals.negative)}</h3></div>
        <div className="card"><small>Алгебраическая сумма проводок</small><h3>{ledgerRub(read.data.totals.net)}</h3></div>
      </div>
      {read.data.totals.otherEntries!=='0'&&<p role="status" className="note">Прочие категории: {read.data.totals.otherEntries} записей. Суммы учтены в итоге, исходные названия не раскрываются.</p>}
      <label>Счёт<select className="field" value={account} onChange={e=>{const v=e.currentTarget.value;if(v==='all')onAccount(v);else{const found=ledgerAccounts.find(a=>a===v);if(found)onAccount(found);}}}>
        <option value="all">Все счета</option>{ledgerAccounts.map(a=><option key={a} value={a}>{accounts[a]}</option>)}
      </select></label>
      {!read.data.rows.some(row=>account==='all'||row.account===account)?<p className="empty">В выбранном разделе нет проводок.</p>:
      <div style={{overflowX:'auto'}}><table style={{width:'100%',whiteSpace:'nowrap'}}><caption>Группы проводок</caption>
        <thead><tr><th scope="col">Счёт</th><th scope="col">Вид</th><th scope="col">Записей</th><th scope="col">Плюс</th><th scope="col">Минус (модуль)</th><th scope="col">Итого</th></tr></thead>
        <tbody>{read.data.rows.filter(row=>account==='all'||row.account===account).map(row=><tr key={row.account+':'+row.kind}>
          <td>{accounts[row.account]}</td><td>{kinds[row.kind]}</td><td>{row.entries}</td><td>{ledgerRub(row.positive)}</td><td>{ledgerRub(row.negative)}</td><td>{ledgerRub(row.net)}</td>
        </tr>)}</tbody></table></div>}
      <p className="note">Итоги относятся ко всему периоду, фильтр меняет только видимые строки. Это не оборот денежных средств, банковская сверка, прибыль или налоговая база. Включение разных счетов может учитывать обе стороны одной проводки. Данных о банковской выписке этот отчёт не содержит.</p>
    </>}
  </div>;
}
