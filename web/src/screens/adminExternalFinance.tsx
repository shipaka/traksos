import {AdminExternalAlerts} from './adminExternalAlerts.tsx';
import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
type Scope={accountingKey:string;serviceKey:string;currency:string};
type Totals={chargesMinor:string;creditsMinor:string;netMinor:string;fixedNetMinor:string;variableNetMinor:string;unclassifiedNetMinor:string};
type Rollup={status:'unknown';reason:string;totals:null}|{status:'complete';totals:Totals;estimateCount:number;services:{serviceKey:string;netMinor:string;estimateCount:number}[]};
type Projection={status:'unknown';reason:string}|{status:'complete';window:{amountMinor:number}};
type Comparison={status:'unknown';reason:string}|{status:'report';baseline:Projection;current:Projection;anomaly:{status:string;growthBps?:number|null;deltaMinor?:number;usageComparison?:string;unitCostComparison?:string}};
const money=(value:string|number,currency:string)=>{
  const raw=String(value);if(!/^-?\d+$/.test(raw))return '—';
  if(currency!=='RUB')return raw+' '+currency+' (мин. ед.)';
  const sign=raw.startsWith('-')?'−':'',digits=raw.replace(/^-/,'').padStart(3,'0');
  return sign+digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0')+','+digits.slice(-2)+' ₽';
};
const reason=(x:string)=>({coverage_gap:'Не все дни сверены',incomplete_service:'Не все выбранные сервисы сверены',
  unreconciled:'Есть неподтверждённые операции',policy_unavailable:'Пороги не настроены',source_unavailable:'Источник недоступен',
  source_limit:'Превышен допустимый объём данных',scope_limit:'Слишком много областей для одного запроса'} as Record<string,string>)[x]??'Недостаточно проверенных данных';
const direction=(x:string|undefined)=>({increased:'Вырос',decreased:'Снизился',unchanged:'Не изменился'} as Record<string,string>)[x??'']??'Неизвестно';
const labels:Record<keyof Totals,string>={chargesMinor:'Начисленные расходы',creditsMinor:'Кредит-ноты и корректировки',
  netMinor:'Чистые расходы',fixedNetMinor:'Постоянные',variableNetMinor:'Переменные',unclassifiedNetMinor:'Без классификации'};
export function AdminExternalFinance(){
  const [open,setOpen]=useState(false),[available,setAvailable]=useState<boolean|null>(null);
  const [scopes,setScopes]=useState<Scope[]>([]),[group,setGroup]=useState(''),[selected,setSelected]=useState<string[]>([]);
  const [start,setStart]=useState(''),[end,setEnd]=useState(''),[bstart,setBstart]=useState(''),[bend,setBend]=useState(''),[compareKey,setCompareKey]=useState('');
  const [rollup,setRollup]=useState<Rollup|null>(null),[comparison,setComparison]=useState<Comparison|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const generation=useRef(0),pending=useRef(false),owner=useRef<string|null>(null);
  function reset(){
    generation.current++;pending.current=false;owner.current=null;
    setOpen(false);setAvailable(null);setScopes([]);setGroup('');setSelected([]);setCompareKey('');
    setStart('');setEnd('');setBstart('');setBend('');setRollup(null);setComparison(null);setError('');setBusy(false);
  }
  useLayoutEffect(()=>{
    window.addEventListener('traksos-auth-external-change',reset);window.addEventListener('traksos-auth-expired',reset);
    return ()=>{generation.current++;pending.current=false;window.removeEventListener('traksos-auth-external-change',reset);window.removeEventListener('traksos-auth-expired',reset);};
  },[]);
  const groups=[...new Set(scopes.map(s=>s.accountingKey+'|'+s.currency))];
  const options=scopes.filter(s=>s.accountingKey+'|'+s.currency===group);
  const scope=options[0];
  const current=owner.current!==null&&owner.current===getToken();
  function invalidate(){setRollup(null);setComparison(null);setError('');}
  async function run<T,>(fn:()=>Promise<T>,apply:(value:T)=>void){
    const token=getToken();
    if(pending.current||!token)return;
    owner.current=token;const id=++generation.current;pending.current=true;setBusy(true);setError('');
    try{const value=await fn();if(id===generation.current&&token===getToken())apply(value);}
    catch(e){if(id===generation.current&&token===getToken())setError(e instanceof Error?e.message:'Данные недоступны.');}
    finally{if(id===generation.current){pending.current=false;setBusy(false);}}
  }
  function load(){
    setOpen(true);setAvailable(null);setScopes([]);setGroup('');setSelected([]);setCompareKey('');invalidate();
    const requestToken=getToken();
    void run(async()=>{
      const a=await get<{available:boolean}>('/api/admin/external-costs/availability');
      if(requestToken!==getToken())throw Error('Сессия изменилась.');
      if(!a.available)return {available:false,scopes:[] as Scope[],unknown:false};
      const r=await get<{status:string;scopes:Scope[]}>('/api/admin/external-costs/scopes');
      return {available:true,scopes:r.scopes,unknown:r.status!=='available'};
    },r=>{setAvailable(r.available);setScopes(r.scopes);if(r.unknown)setError('Список областей неполон; расчёт недоступен.');});
  }
  function total(){
    if(!scope||!selected.length||!start||!end||start>=end){setError('Выберите сервисы и завершённый период.');return;}
    setRollup(null);
    void run(()=>post<Rollup>('/api/admin/external-costs/rollup',{accountingKey:scope.accountingKey,currency:scope.currency,startDay:start,endDay:end,serviceKeys:selected}),setRollup);
  }
  function compare(){
    if(!scope||!compareKey||!start||!end||!bstart||!bend||bstart>=bend||bend>start||start>=end){setError('Выберите сервис и два завершённых непересекающихся периода одинаковой длительности.');return;}
    setComparison(null);
    const q=new URLSearchParams({accountingKey:scope.accountingKey,serviceKey:compareKey,currency:scope.currency,baselineStartDay:bstart,baselineEndDay:bend,currentStartDay:start,currentEndDay:end});
    void run(()=>get<Comparison>('/api/admin/external-costs/comparison?'+q.toString()),setComparison);
  }
  return <section className="card stack">
    <b>Расходы внешних сервисов и контроль роста</b>
    <div className="note">Сверенные данные отдельно от прогноза безубыточности. Без автоматического изменения тарифов, оплаты или отключения сервисов.</div>
    {!open?<button type="button" className="btn ghost" onClick={load}>Открыть реестр расходов</button>:<>
      {current&&available===false&&<div className="note">Доступ к реальным расходам пока не включён.</div>}
      {current&&available===true&&<>
        {scopes.length===0?<div className="note">Нет доступных областей расходов.</div>:<fieldset disabled={busy} className="stack" style={{border:0,padding:0,margin:0,minWidth:0}}>
          <label className="stack"><span className="label">Учётная область и валюта</span><select className="field" value={group} onChange={e=>{setGroup(e.target.value);setSelected([]);setCompareKey('');invalidate();}}>
            <option value="">Выберите</option>{groups.map(g=><option key={g} value={g}>{g.replace('|',' · ')}</option>)}
          </select></label>
          {scope&&<>
            <span className="label">Сервисы для сводки</span>
            {options.map(s=><label key={s.serviceKey}><input type="checkbox" checked={selected.includes(s.serviceKey)} onChange={e=>{setSelected(v=>e.target.checked?[...v,s.serviceKey]:v.filter(k=>k!==s.serviceKey));invalidate();}}/> {s.serviceKey}</label>)}
            <div className="note">Общий итог относится только к выбранным сервисам, не ко всем расходам компании. Даты UTC, конец периода исключён.</div>
            <label className="stack"><span className="label">Начало периода</span><input type="date" className="field" value={start} onChange={e=>{setStart(e.target.value);invalidate();}}/></label>
            <label className="stack"><span className="label">Конец периода (не включая)</span><input type="date" className="field" value={end} onChange={e=>{setEnd(e.target.value);invalidate();}}/></label>
            <button type="button" className="btn" onClick={total}>Собрать сводку</button>
            <label className="stack"><span className="label">Сервис для сравнения</span><select className="field" value={compareKey} onChange={e=>{setCompareKey(e.target.value);setComparison(null);}}>
              <option value="">Выберите</option>{options.map(s=><option key={s.serviceKey} value={s.serviceKey}>{s.serviceKey}</option>)}</select></label>
            <label className="stack"><span className="label">Начало предыдущего периода</span><input type="date" className="field" value={bstart} onChange={e=>{setBstart(e.target.value);setComparison(null);}}/></label>
            <label className="stack"><span className="label">Конец предыдущего периода (не включая)</span><input type="date" className="field" value={bend} onChange={e=>{setBend(e.target.value);setComparison(null);}}/></label>
            <button type="button" className="btn ghost" onClick={compare}>Сравнить расходы</button>
          </>}
        </fieldset>}
      </>}
      {current&&scope&&compareKey&&<AdminExternalAlerts key={scope.accountingKey+'|'+scope.currency+'|'+compareKey} scope={{accountingKey:scope.accountingKey,currency:scope.currency,serviceKey:compareKey}}/>}
      {current&&busy&&<div className="note" role="status">Загрузка…</div>}
      {current&&error&&<div className="banner warn" role="alert">{error}</div>}
      {current&&scope&&rollup&&<div className="stack" aria-live="polite">
        <b>Сводка выбранных сервисов</b>
        {rollup.status==='unknown'?<div className="banner warn">{reason(rollup.reason)}. Итог неизвестен.</div>:<>
          {(Object.keys(labels) as (keyof Totals)[]).map(k=><div key={k} className="sum"><span>{labels[k]}</span><b>{money(rollup.totals[k],scope.currency)}</b></div>)}
          {rollup.services.map(s=><div key={s.serviceKey} className="sum"><span>{s.serviceKey}</span><span>{money(s.netMinor,scope.currency)}</span></div>)}
          <div className="note">Оценочных записей исключено: {rollup.estimateCount}. Не является подтверждением прибыли или всех расходов компании.</div>
        </>}
      </div>}
      {current&&scope&&comparison&&<div className="stack" aria-live="polite"><b>Сравнение: {compareKey}</b>
        {comparison.status==='unknown'?<div className="banner warn">{reason(comparison.reason)}</div>:<>
          <div className="sum"><span>Предыдущий период</span><span>{comparison.baseline.status==='complete'?money(comparison.baseline.window.amountMinor,scope.currency):'Неизвестно'}</span></div>
          <div className="sum"><span>Текущий период</span><span>{comparison.current.status==='complete'?money(comparison.current.window.amountMinor,scope.currency):'Неизвестно'}</span></div>
          <div className={comparison.anomaly.status==='increase'||comparison.anomaly.status==='new_spend'?'banner warn':'note'}>{({increase:'Подтверждён рост выше порога',new_spend:'Появились новые расходы',normal:'Порог роста не превышен'} as Record<string,string>)[comparison.anomaly.status]??'Оценка аномалии недоступна'}</div>
          {comparison.anomaly.deltaMinor!==undefined&&<div className="sum"><span>Изменение</span><span>{money(comparison.anomaly.deltaMinor,scope.currency)}</span></div>}
          <div className="note">Объём использования: {direction(comparison.anomaly.usageComparison)}. Удельная стоимость: {direction(comparison.anomaly.unitCostComparison)}. Это наблюдение, не доказанная причина роста.</div>
        </>}
      </div>}
      <button type="button" className="btn ghost" onClick={reset}>Закрыть реестр</button>
    </>}
  </section>;
}
