import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
type Scope={accountingKey:string;currency:string;asOfDay:string};
type Direction='receivable'|'payable';type Funds='own'|'transit';
type Bucket={outstandingMinor:string;overdueMinor:string;dueTodayMinor:string;within7Minor:string;within30Minor:string;laterMinor:string;unknownDueMinor:string;overpaymentMinor:string;settledMinor:string;pendingEventCount:number};
type Group={counterpartyKey:string;funds:Funds;direction:Direction;outstandingMinor:string;overdueMinor:string;unknownDueMinor:string;overpaymentMinor:string;settledMinor:string;obligationCount:number;pendingEventCount:number;uncertainCount:number};
type CalendarItem={dueDay:string|null;funds:Funds;direction:Direction;obligationCount:number;outstandingMinor:string;timing:string};
type Scenario={endingMinor:string;minimumMinor:string;firstBelowReserveDay:number|null;firstNegativeDay:number|null;reserveShortfallMinor:string};
type Liquidity={status:'unknown';reason:string}|{status:'scenario';horizonDays:number;startingOwnMinor:string;reserveMinor:string;
  scenarios:{scheduledReceipts:Scenario;noReceipts:Scenario};timeline:{dayOffset:number;assumedReceiptsMinor:string;assumedPaymentsMinor:string;scheduledEndMinor:string;stressEndMinor:string}[];
  excluded:{overdueReceivablesMinor:string;undatedReceivablesMinor:string;laterReceivablesMinor:string;laterPayablesMinor:string;
    transitReceivablesMinor:string;transitPayablesMinor:string;overpaymentsMinor:string;pendingOwnEvents:number;uncertainOwnObligations:number};
  assumedImmediate:{undatedPayablesMinor:string;overduePayablesMinor:string}};
type Report={status:'unknown';reason:string}|{status:'report';scope:Scope;summary:{totals:Record<Funds,Record<Direction,Bucket>>;groups:Group[];uncertainCount:number};calendar:{items:CalendarItem[]};liquidity:Liquidity|null};
type Complete=Extract<Report,{status:'report'}>;
const funds={own:'Собственные',transit:'Транзитные'} as const;
const directions={receivable:'Дебиторская',payable:'Кредиторская'} as const;
const timing:Record<string,string>={overdue:'Просрочено на дату отчёта',due_on_cutoff:'На дату отчёта',future:'После даты отчёта',unknown_due:'Срок не установлен'};
const reasons:Record<string,string>={source_unavailable:'Источник недоступен',coverage_gap:'Реестр неполон',bank_coverage_gap:'Банковская сверка неполна',balance_coverage_gap:'Нет подтверждённого остатка собственных средств',scope_mismatch:'Учётная область не совпадает'};
function money(s:string,currency:string){
  if(!/^-?\d+$/.test(s))return '—';
  if(currency!=='RUB')return s+' '+currency+' (мин. ед.)';
  const sign=s.startsWith('-')?'−':'',digits=s.replace(/^-/,'').padStart(3,'0');
  return sign+digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0')+','+digits.slice(-2)+' ₽';
}
// CSV cells are text, not executable formulas or rounded floating-point
// values. Prefix untrusted identifiers and exact minor-unit amounts with an
// apostrophe, then quote/escape all cells (including newline and semicolon).
function cell(value:string|number){return '"'+("'"+String(value)).replace(/"/g,'""')+'"';}
function exportCounterparties(r:Complete){
  const header=['Юрлицо','Валюта','Срез МСК','Контрагент','Средства','Направление','Остаток (мин. ед.)','Просрочено (мин. ед.)','Без срока (мин. ед.)','Переплата (мин. ед.)','Расчёты (мин. ед.)','Обязательства','Неподтверждённые операции','Спорные/неподтверждённые обязательства'];
  const rows=r.summary.groups.map(g=>[r.scope.accountingKey,r.scope.currency,r.scope.asOfDay,g.counterpartyKey,funds[g.funds],directions[g.direction],g.outstandingMinor,g.overdueMinor,g.unknownDueMinor,g.overpaymentMinor,g.settledMinor,g.obligationCount,g.pendingEventCount,g.uncertainCount]);
  const content='\uFEFF'+[header.map(v=>'"'+v+'"').join(';'),...rows.map(row=>row.map(cell).join(';'))].join('\r\n');
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='traksos-debt-'+r.scope.asOfDay+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function AdminDebtCabinet(){
  const [opened,setOpened]=useState(false),[available,setAvailable]=useState<boolean|null>(null),[busy,setBusy]=useState(false);
  const [entity,setEntity]=useState(''),[currency,setCurrency]=useState('RUB'),[asOf,setAsOf]=useState('');
  const [forecast,setForecast]=useState(true),[horizon,setHorizon]=useState('30'),[reserve,setReserve]=useState('0');
  const [report,setReport]=useState<Report|null>(null),[error,setError]=useState('');
  const [view,setView]=useState<'groups'|'calendar'|'liquidity'>('groups'),[page,setPage]=useState(0);
  const owner=useRef<string|null>(null),seq=useRef(0),pending=useRef(false);
  function reset(){
    seq.current++;pending.current=false;owner.current=null;setOpened(false);setAvailable(null);setBusy(false);
    setEntity('');setCurrency('RUB');setAsOf('');setForecast(true);setHorizon('30');setReserve('0');
    setReport(null);setError('');setPage(0);setView('groups');
  }
  useLayoutEffect(()=>{
    window.addEventListener('traksos-auth-external-change',reset);window.addEventListener('traksos-auth-expired',reset);
    return ()=>{seq.current++;pending.current=false;window.removeEventListener('traksos-auth-external-change',reset);window.removeEventListener('traksos-auth-expired',reset);};
  },[]);
  const authorized=owner.current!==null&&owner.current===getToken();
  function invalidate(){setReport(null);setError('');setPage(0);}
  async function run<T,>(fn:()=>Promise<T>,apply:(v:T)=>void){
    const token=getToken();if(!token||pending.current)return;
    owner.current=token;const id=++seq.current;pending.current=true;setBusy(true);setError('');
    try{const r=await fn();if(id===seq.current&&token===getToken())apply(r);}
    catch(e){if(id===seq.current&&token===getToken())setError(e instanceof Error?e.message:'Отчёт недоступен.');}
    finally{if(id===seq.current){pending.current=false;setBusy(false);}}
  }
  function open(){setOpened(true);void run(()=>get<{available:boolean}>('/api/admin/finance/debt/availability'),r=>setAvailable(r.available));}
  function load(){
    invalidate();
    const h=Number(horizon);
    if(!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(entity)||!/^[A-Z]{3}$/.test(currency)||!asOf||
      (forecast&&(!/^\d+$/.test(horizon)||!Number.isSafeInteger(h)||h<1||h>366||!/^(0|[1-9][0-9]{0,29})$/.test(reserve)))){
      setError('Проверьте учётную область, валюту, дату, горизонт и резерв.');return;
    }
    void run(()=>post<Report>('/api/admin/finance/debt/report',{accountingKey:entity,currency,asOfDay:asOf,
      ...(forecast?{liquidity:{horizonDays:h,reserveMinor:reserve}}:{})}),setReport);
  }
  const visible=authorized&&report?.status==='report'?report:null;
  const rows=visible?(view==='groups'?visible.summary.groups.length:view==='calendar'?visible.calendar.items.length:
    visible.liquidity?.status==='scenario'?visible.liquidity.timeline.length:0):0;
  const format=(s:string)=>money(s,visible?.scope.currency??currency);
  const size=20;
  return <section className="card stack">
    <b>Задолженность и календарь расчётов</b>
    <div className="note">Собственные и транзитные обязательства отдельно. Отчёт не создаёт платежи и не признаёт доход.</div>
    {!opened?<button type="button" className="btn ghost" onClick={open}>Открыть отчёт</button>:<>
      {authorized&&available===false&&<div className="banner warn">Подтверждённый банковский и бухгалтерский источник пока не подключён. Остатки и прогноз неизвестны.</div>}
      {authorized&&available===true&&<fieldset disabled={busy} className="stack" style={{border:0,padding:0,margin:0,minWidth:0}}>
        <label className="stack"><span className="label">Ключ разрешённой учётной области</span><input className="field" value={entity} onChange={e=>{setEntity(e.target.value);invalidate();}}/></label>
        <label className="stack"><span className="label">Валюта (ISO)</span><input className="field" maxLength={3} value={currency} onChange={e=>{setCurrency(e.target.value.toUpperCase());invalidate();}}/></label>
        <label className="stack"><span className="label">Завершённый учётный день (МСК)</span><input type="date" className="field" value={asOf} onChange={e=>{setAsOf(e.target.value);invalidate();}}/></label>
        <label><input type="checkbox" checked={forecast} onChange={e=>{setForecast(e.target.checked);invalidate();}}/> Рассчитать сценарии ликвидности</label>
        {forecast&&<>
          <label className="stack"><span className="label">Горизонт, дней</span><input type="number" min={1} max={366} className="field" value={horizon} onChange={e=>{setHorizon(e.target.value);invalidate();}}/></label>
          <label className="stack"><span className="label">Целевой резерв (целые мин. ед. валюты; для RUB — копейки)</span><input className="field" inputMode="numeric" value={reserve} onChange={e=>{setReserve(e.target.value);invalidate();}}/></label>
        </>}
        <button type="button" className="btn" onClick={load}>Сформировать отчёт</button>
      </fieldset>}
      {authorized&&busy&&<div className="note" role="status">Загрузка…</div>}
      {authorized&&error&&<div role="alert" className="banner warn">{error}</div>}
      {authorized&&report?.status==='unknown'&&<div className="banner warn">{reasons[report.reason]??'Данные не прошли сверку'}. Подтверждённого итога нет.</div>}
      {visible&&<>
        <div className="note">Срез: {visible.scope.accountingKey} · {visible.scope.currency} · {visible.scope.asOfDay} МСК. Спорных/неподтверждённых обязательств: {visible.summary.uncertainCount}.</div>
        {(['own','transit'] as const).map(f=><div key={f} className="stack"><b>{funds[f]} средства</b>
          {(['receivable','payable'] as const).map(d=>{const b=visible.summary.totals[f][d];return <div key={d} className="stack" style={{gap:4}}>
            <div className="sum"><span>{directions[d]} задолженность</span><b>{format(b.outstandingMinor)}</b></div>
            <div className="sum"><span>Просрочено</span><span>{format(b.overdueMinor)}</span></div>
            <div className="sum"><span>7 дней / 8–30 дней</span><span>{format(b.within7Minor)} / {format(b.within30Minor)}</span></div>
            <div className="sum"><span>Без срока / переплата</span><span>{format(b.unknownDueMinor)} / {format(b.overpaymentMinor)}</span></div>
          </div>;})}</div>)}
        <label className="stack"><span className="label">Детализация</span><select className="field" value={view} onChange={e=>{setView(e.target.value as typeof view);setPage(0);}}>
          <option value="groups">Контрагенты</option><option value="calendar">Календарь договорных сроков</option><option value="liquidity">Ликвидность</option>
        </select></label>
        {view==='groups'&&<>{visible.summary.groups.slice(page*size,(page+1)*size).map((g,i)=><div className="stack" key={page*size+i}>
          <b>{g.counterpartyKey}</b><span>{funds[g.funds]} · {directions[g.direction]}</span>
          <div className="sum"><span>Остаток</span><b>{format(g.outstandingMinor)}</b></div>
          <div className="note">Просрочено: {format(g.overdueMinor)}. Обязательств: {g.obligationCount}. Не подтверждено: {g.uncertainCount}.</div>
        </div>)}
          <button type="button" className="btn ghost" onClick={()=>{if(owner.current===getToken()&&getToken())exportCounterparties(visible);}}>Скачать CSV по контрагентам</button>
          <div className="note">CSV: точные суммы в минимальных единицах, текстовые ячейки, без банковских реквизитов и первичных документов.</div>
        </>}
        {view==='calendar'&&<><div className="note">Договорные сроки, а не гарантированные даты поступления денег.</div>
          {visible.calendar.items.slice(page*size,(page+1)*size).map((i,n)=><div key={n} className="stack">
            <b>{i.dueDay??'Без срока'} · {timing[i.timing]??'Неизвестно'}</b>
            <div className="sum"><span>{funds[i.funds]} · {directions[i.direction]} ({i.obligationCount})</span><span>{format(i.outstandingMinor)}</span></div>
          </div>)}</>}
        {view==='liquidity'&&<>
          {visible.liquidity?.status==='scenario'?<>
            <div className="note">Сценарии только по выбранным обязательствам; не полный прогноз движения денег. Транзитные суммы исключены.</div>
            <div className="sum"><span>Собственные доступные средства</span><b>{format(visible.liquidity.startingOwnMinor)}</b></div>
            <div className="sum"><span>Целевой резерв</span><span>{format(visible.liquidity.reserveMinor)}</span></div>
            {(['scheduledReceipts','noReceipts'] as const).map(k=>{const s=visible.liquidity!.status==='scenario'?visible.liquidity!.scenarios[k]:null;return s&&<div key={k} className="stack">
              <b>{k==='scheduledReceipts'?'При поступлениях по срокам':'Без ожидаемых поступлений'}</b>
              <div className="sum"><span>Итог / минимум</span><span>{format(s.endingMinor)} / {format(s.minimumMinor)}</span></div>
              <div className="sum"><span>Недостача до резерва</span><b>{format(s.reserveShortfallMinor)}</b></div>
              <div className="note">Первый отрицательный день: {s.firstNegativeDay??'нет в сценарии'} (день 0 — дата среза).</div>
            </div>;})}
            <div className="note">Просроченные и неопределённые поступления не включены; просроченные/без срока выплаты условно отнесены к дню 0.</div>
            {visible.liquidity.timeline.slice(page*size,(page+1)*size).map(i=><div key={i.dayOffset} className="sum"><span>День {i.dayOffset}</span><span>{format(i.scheduledEndMinor)} / {format(i.stressEndMinor)}</span></div>)}
          </>:<div className="note">{visible.liquidity?.status==='unknown'?reasons[visible.liquidity.reason]??'Прогноз недоступен':'Прогноз не запрошен'}</div>}
        </>}
        {rows>size&&<div className="sum"><button type="button" className="btn ghost" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Назад</button>
          <span>{page+1} / {Math.ceil(rows/size)}</span><button type="button" className="btn ghost" disabled={(page+1)*size>=rows} onClick={()=>setPage(p=>p+1)}>Далее</button></div>}
      </>}
      <button type="button" className="btn ghost" onClick={reset}>Закрыть отчёт</button>
    </>}
  </section>;
}
