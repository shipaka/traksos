import { useLayoutEffect, useRef, useState } from 'react';
import { getToken, post } from '../api.ts';

type Scenario = {
  projectedResultMinor:string; ownRevenueMinor:string; totalCostsMinor:string;
  variableCostsMinor:string; contributionPerOrderMinor:string; breakEvenOrders:string|null;
};
type Result = {
  forecast:{ forecastDays:number; scenarios:Record<'low'|'base'|'high',Scenario>;
    scenarioRange:{lowerMinor:string;upperMinor:string} };
  observation:null|{period:{from:string;toExclusive:string};postings:{kind:string;amountMinor:string;count:string}[]};
};
const initial = {days:'30',fixed:'',revenue:'',variable:'',low:'',base:'',high:'',from:'',to:''};
const names={low:'Пессимистичный',base:'Базовый',high:'Оптимистичный'} as const;
const fields=[
  ['days','Дней в прогнозе'],['fixed','Постоянные расходы за период, ₽'],
  ['revenue','Собственный доход с заказа, ₽'],['variable','Переменные расходы на заказ, ₽'],
  ['low','Заказов: пессимистичный'],['base','Заказов: базовый'],['high','Заказов: оптимистичный'],
] as const;
function numberInput(s:string) {
  return /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : null;
}
function moneyInput(s:string) {
  const match=/^(\d+)(?:[,.](\d{1,2}))?$/.exec(s.trim());
  return match ? numberInput(match[1]+(match[2]??'').padEnd(2,'0')) : null;
}
function rubExact(s:string) {
  const sign=s.startsWith('-')?'−':'';
  const digits=s.replace(/^-/,'').padStart(3,'0');
  return sign+digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0')+','+digits.slice(-2)+' ₽';
}

export function AdminBreakEven() {
  const [open,setOpen]=useState(false);
  const [form,setForm]=useState(initial);
  const [observe,setObserve]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [result,setResult]=useState<{token:string;data:Result}|null>(null);
  const generation=useRef(0);
  const pending=useRef(false);
  useLayoutEffect(()=>{
    function clear(){
      generation.current++;
      pending.current=false;
      setOpen(false);setForm(initial);setObserve(false);setBusy(false);setError('');setResult(null);
    }
    window.addEventListener('traksos-auth-external-change',clear);
    window.addEventListener('traksos-auth-expired',clear);
    return ()=>{
      generation.current++;
      pending.current=false;
      window.removeEventListener('traksos-auth-external-change',clear);
      window.removeEventListener('traksos-auth-expired',clear);
    };
  },[]);
  const change=(key:keyof typeof initial,value:string)=>{
    setForm(f=>({...f,[key]:value}));setResult(null);setError('');
  };
  async function calculate(){
    if(pending.current)return;
    const token=getToken();
    if(!token){setError('Войдите в кабинет администратора.');return;}
    const days=numberInput(form.days),fixed=moneyInput(form.fixed),revenue=moneyInput(form.revenue),
      variable=moneyInput(form.variable),low=numberInput(form.low),base=numberInput(form.base),high=numberInput(form.high);
    setResult(null);
    if(days===null||days<1||days>366||fixed===null||revenue===null||variable===null||
        low===null||base===null||high===null||low>base||base>high||
        (observe&&(!form.from||!form.to||form.from>=form.to))){
      setError('Заполните все поля, укажите корректный период и возрастающее число заказов.');return;
    }
    const assumption=(orders:number)=>({orders,ownRevenuePerOrderMinor:revenue,variableCostPerOrderMinor:variable});
    const id=++generation.current;
    pending.current=true;setBusy(true);setError('');
    try{
      const data=await post<Result>('/api/admin/finance/break-even',{
        forecastDays:days,fixedCostsMinor:fixed,assumptions:{low:assumption(low),base:assumption(base),high:assumption(high)},
        ...(observe?{observationPeriod:{from:form.from,toExclusive:form.to}}:{})
      });
      if(id===generation.current&&token===getToken())setResult({token,data});
    }catch(e){
      if(id===generation.current&&token===getToken())setError(e instanceof Error?e.message:'Расчёт недоступен.');
    }finally{
      if(id===generation.current){pending.current=false;setBusy(false);}
    }
  }
  const visible=result?.token===getToken()?result?.data:null;
  return <section className="card stack">
    <b>Сценарный прогноз безубыточности</b>
    <div className="note">Расчёт по вашим предположениям. Не изменяет тарифы, баланс, платежи и обязательства.</div>
    {!open?<button type="button" className="btn ghost" onClick={()=>setOpen(true)}>Открыть расчёт</button>:<>
      <fieldset disabled={busy} className="stack" style={{border:0,padding:0,margin:0,minWidth:0}}>
        <div className="note">Указывайте доход самой платформы, без денег исполнителей и поставщиков. Суммы в рублях, до двух знаков после запятой.</div>
        {fields.map(([key,label])=><label key={key} className="stack" style={{gap:4}}>
          <span className="label">{label}</span>
          <input className="field" inputMode={['fixed','revenue','variable'].includes(key)?'decimal':'numeric'} value={form[key]} onChange={e=>change(key,e.target.value)}/>
        </label>)}
        <label><input type="checkbox" checked={observe} onChange={e=>{setObserve(e.target.checked);setResult(null);setError('');}}/> Показать внутренние проводки за прошлый период</label>
        {observe&&<div className="stack">
          <div className="banner warn">Это не банковская выписка и не фактическая прибыль. Возможны тестовые проводки, начисления и корректировки.</div>
          <label className="stack"><span className="label">Начало периода (МСК)</span><input type="date" className="field" value={form.from} onChange={e=>change('from',e.target.value)}/></label>
          <label className="stack"><span className="label">Конец периода, не включая дату (МСК)</span><input type="date" className="field" value={form.to} onChange={e=>change('to',e.target.value)}/></label>
        </div>}
      </fieldset>
      <button type="button" className="btn" disabled={busy} onClick={calculate}>{busy?'Расчёт…':'Рассчитать'}</button>
      {error&&<div className="banner warn" role="alert">{error}</div>}
      {visible&&<div className="stack" aria-live="polite">
        <b>Прогноз на {visible.forecast.forecastDays} дн.</b>
        {(['low','base','high'] as const).map(key=>{
          const s=visible.forecast.scenarios[key];
          return <div key={key} className="stack" style={{gap:4}}>
            <b>{names[key]}</b>
            <div className="sum"><span>Доход платформы</span><span>{rubExact(s.ownRevenueMinor)}</span></div>
            <div className="sum"><span>Расходы</span><span>{rubExact(s.totalCostsMinor)}</span></div>
            <div className="sum"><span>Прогноз результата</span><b>{rubExact(s.projectedResultMinor)}</b></div>
            <div className="sum"><span>Заказов до безубыточности</span><span>{s.breakEvenOrders??'Нет положительной маржи'}</span></div>
          </div>;
        })}
        <div className="note">Диапазон сценариев: {rubExact(visible.forecast.scenarioRange.lowerMinor)} — {rubExact(visible.forecast.scenarioRange.upperMinor)}. Это не статистический доверительный интервал.</div>
        {visible.observation&&<div className="stack">
          <b>Внутренние проводки · {visible.observation.period.from} — {visible.observation.period.toExclusive} (не включая)</b>
          <div className="note">Подтверждённая выручка, расходы и итог периода неизвестны. Проводки не использованы в прогнозе.</div>
          {visible.observation.postings.length===0?<div className="note">Проводки не найдены; это не подтверждает нулевые расходы или выручку.</div>:visible.observation.postings.map(p=><div key={p.kind} className="sum"><span>{p.kind} · {p.count} записей</span><span>{rubExact(p.amountMinor)}</span></div>)}
        </div>}
      </div>}
      <button type="button" className="btn ghost" disabled={busy} onClick={()=>{setOpen(false);setResult(null);setError('');setForm(initial);setObserve(false);}}>Закрыть расчёт</button>
    </>}
  </section>;
}
