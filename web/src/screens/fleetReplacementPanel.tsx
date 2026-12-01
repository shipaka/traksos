import { useEffect, useRef, useState } from 'react';
import { get, getToken, post } from '../api.ts';
import { fleetCostCapabilityEnabled } from './fleetCostCapabilityView.ts';
import type { FleetCostSelection, FleetCostVehicleOption } from './fleetCostSelection.ts';
import { formatCostKopecks } from './fleetCostReportView.ts';
import { buildReplacementRequest, decodeReplacement, replacementFields, replaceFields, type Draft } from './fleetReplacementView.ts';
import { nominalMonthlyAverage, replacementCostBreakdown } from './fleetReplacementBreakdown.ts';

type Props = {sessionKey:string; isCurrent:()=>boolean; garage:readonly FleetCostVehicleOption[]; selection:FleetCostSelection};
const labels:Record<string,string> = {maintenance:'Обслуживание и ремонт',operation:'Эксплуатация',downtime:'Простой',
  other:'Прочие расходы',residualSale:'Продажа в конце периода',purchase:'Покупка другого ТС',immediateSale:'Продажа текущего ТС сейчас'};
const empty = (keys:readonly string[]):Draft => Object.fromEntries(keys.map(k=>[k,{low:'',high:''}]));
const scope = (p:Props) => JSON.stringify([p.sessionKey,p.selection,p.garage.map(v=>v.id).sort()]);
const comparisons = {
  unavailable:'Недостаточно исходных данных',replacement_range_lower:'Расходы на замену ниже в заданных диапазонах',
  keep_range_lower:'Расходы на сохранение ниже в заданных диапазонах',equal:'Расчётные затраты равны',
  ranges_overlap_or_touch:'Диапазоны пересекаются или соприкасаются — однозначного результата нет',
};
const format = (r:{low:number;high:number}|null) => !r?'Не рассчитано':
  r.low===r.high?formatCostKopecks(String(r.low)):formatCostKopecks(String(r.low))+' — '+formatCostKopecks(String(r.high));

export function FleetReplacementPanel(p:Props){
  if(p.selection.vehicleIds.length!==1||!p.isCurrent()||!getToken())return null;
  return <ReplacementSession key={scope(p)} {...p}/>;
}
function ReplacementSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(scope(p)),alive=useRef(false),invalid=useRef(false);
  const generation=useRef(0),lock=useRef(false),allowedRef=useRef(false);
  const [allowed,setAllowed]=useState(false),[opened,setOpened]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const [months,setMonths]=useState('12'),[keep,setKeep]=useState(()=>empty(replacementFields)),[replace,setReplace]=useState(()=>empty(replaceFields));
  const [result,setResult]=useState<ReturnType<typeof decodeReplacement>>(null);
  const current=()=>alive.current&&!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.isCurrent()&&scope(latest.current)===initial.current&&document.visibilityState!=='hidden';
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{generation.current++;allowedRef.current=false;lock.current=false;setAllowed(false);setOpened(false);
      setResult(null);setBusy(false);setFailed(false);setKeep(empty(replacementFields));setReplace(empty(replaceFields));};
    const check=async()=>{
      hide();const g=generation.current;
      if(!current())return;
      try{
        const raw=await get<unknown>('/api/fleet/replacement-scenario/capability');
        if(current()&&g===generation.current){allowedRef.current=fleetCostCapabilityEnabled(raw);setAllowed(allowedRef.current);}
      }catch{/* disabled or unavailable: leave hidden */}
    };
    const auth=()=>{invalid.current=true;hide();};
    const visibility=()=>{if(document.visibilityState==='hidden')hide();else void check();};
    window.addEventListener('traksos-auth-external-change',auth);
    window.addEventListener('traksos-auth-expired',auth);
    document.addEventListener('visibilitychange',visibility);
    void check();
    return()=>{alive.current=false;generation.current++;allowedRef.current=false;
      window.removeEventListener('traksos-auth-external-change',auth);
      window.removeEventListener('traksos-auth-expired',auth);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const request=buildReplacementRequest(p.selection,p.garage.map(v=>v.id),months,keep,replace);
  const breakdown=result&&request?replacementCostBreakdown(request.scenario):null;
  const submit=async()=>{
    if(!current()||!allowedRef.current||lock.current||!request)return;
    const g=++generation.current;lock.current=true;setBusy(true);setFailed(false);setResult(null);
    try{
      const raw=await post<unknown>('/api/fleet/replacement-scenario',request);
      if(!current()||g!==generation.current)return;
      const decoded=decodeReplacement(raw,request);
      if(!decoded)throw Error('invalid scenario response');
      setResult(decoded);
    }catch{if(current()&&g===generation.current)setFailed(true);}
    finally{if(current()&&g===generation.current){lock.current=false;setBusy(false);}}
  };
  if(!allowed||!current())return null;
  return <section className="card stack" aria-label="Сценарное сравнение техники">
    <button className="btn ghost" type="button" aria-expanded={opened} disabled={busy}
      onClick={()=>{setOpened(!opened);setResult(null);setFailed(false);}}>{opened?'Скрыть сравнение':'Сравнить содержание и замену ТС'}</button>
    {opened&&<form className="stack" onSubmit={e=>{e.preventDefault();void submit();}}>
      <b>{p.garage.find(v=>v.id===p.selection.vehicleIds[0])?.label||'Выбранная машина'}</b>
      <span className="note">Введите диапазоны в рублях за весь срок. Для точной суммы укажите одинаковые границы. Пустые обе границы — неизвестная сумма; ноль вводится явно. Не учитывайте простой дважды.</span>
      <label>Срок сравнения, месяцев <input type="number" min={1} max={120} value={months} disabled={busy}
        onChange={e=>{setMonths(e.currentTarget.value);setResult(null);setFailed(false);}}/></label>
      <ScenarioFields title="Оставить текущую машину" keys={replacementFields} values={keep} busy={busy} change={(key,value)=>{setKeep(v=>({...v,[key]:value}));setResult(null);setFailed(false);}}/>
      <ScenarioFields title="Заменить машину" keys={replaceFields} values={replace} busy={busy} change={(key,value)=>{setReplace(v=>({...v,[key]:value}));setResult(null);setFailed(false);}}/>
      <button type="submit" className="btn primary" disabled={!request||busy}>{busy?'Расчёт…':'Рассчитать сценарии'}</button>
      {failed&&<span role="alert">Не удалось проверить результат. Повторите запрос или проверьте доступ.</span>}
      {result&&<div className="stack" role="status">
        <b>Оставить: {format(result.keep.netCost)}</b>
        <b>Заменить: {format(result.replace.netCost)}</b>
        <b>Разница (заменить минус оставить): {format(result.delta)}</b>
        <span>{comparisons[result.comparison]}</span>
        {breakdown&&request&&<details className="stack">
          <summary>Из чего складывается разница</summary>
          <span className="note">Заменить минус оставить: отрицательная величина уменьшает затраты на замену, положительная увеличивает. Пустая статья не считается нулём.</span>
          {breakdown.rows.map(row=><div key={row.key}>{labels[row.key]}: {format(row.difference)}</div>)}
          <b>Покупка минус продажа текущего ТС: {format(breakdown.acquisitionNet)}</b>
          <span className="note">Это разница двух предполагаемых сумм, а не необходимый денежный резерв: сроки поступления денег, кредит и остаток средств не учтены.</span>
          <b>Средние расчётные затраты в месяц</b>
          <div>Оставить: {format(nominalMonthlyAverage(result.keep.netCost,request.scenario.horizonMonths))}</div>
          <div>Заменить: {format(nominalMonthlyAverage(result.replace.netCost,request.scenario.horizonMonths))}</div>
          <div>Разница: {format(nominalMonthlyAverage(result.delta,request.scenario.horizonMonths))}</div>
          <span className="note">Среднее за весь срок с учётом разовых покупок и продаж, не ежемесячный платёж или график денежных потоков.</span>
        </details>}
        {result.purchaseThreshold ? <div className="stack">
          <b>Расчётная граница цены покупки: {format(result.purchaseThreshold)}</b>
          {result.purchaseThreshold.high<0
            ? <span className="note">Даже бесплатная замена дороже содержания по всем заданным диапазонам; неотрицательной цены равенства нет.</span>
            : <span className="note">При цене строго ниже нижней границы замена дешевле во всех заданных сочетаниях; строго выше верхней — содержание дешевле. Внутри или на границах диапазона однозначного преимущества нет. Отрицательные границы — математический результат, не возможная цена покупки.</span>}
          <span className="note">Граница рассчитана без цены покупки, при неизменных остальных допущениях и за тот же срок. Это не рыночная оценка и не рекомендация к покупке.</span>
        </div> : <span className="note">Граница цены покупки не рассчитана: не заполнены остальные статьи обоих сценариев.</span>}
        {result.keep.missing.length>0&&<span className="note">Не указано (оставить): {result.keep.missing.map(k=>labels[k]).join(', ')}</span>}
        {result.replace.missing.length>0&&<span className="note">Не указано (заменить): {result.replace.missing.map(k=>labels[k]).join(', ')}</span>}
        <span className="note">История отдельно, не прибавляется к прогнозу. Только частичные учтённые платежи и возвраты по заказам, не общие расходы и не банковская сверка.</span>
        {result.history.map(h=><div key={h.from}>{h.from} — до {h.toExclusive}: {h.observedKopecks===null?'Нет доступной суммы':formatCostKopecks(h.observedKopecks)}</div>)}
        <span className="note">Расчёт без дисконтирования; не оценка рынка, не гарантия и не указание покупать технику.</span>
      </div>}
    </form>}
  </section>;
}
function ScenarioFields(p:{title:string;keys:readonly string[];values:Draft;busy:boolean;change:(key:string,value:{low:string;high:string})=>void}){
  return <fieldset className="stack" disabled={p.busy}><legend>{p.title}</legend>
    {p.keys.map(key=><div className="stack" key={key}><b>{labels[key]}</b>
      <label>От, ₽ <input inputMode="decimal" value={p.values[key].low} maxLength={14}
        onChange={e=>p.change(key,{...p.values[key],low:e.currentTarget.value})}/></label>
      <label>До, ₽ <input inputMode="decimal" value={p.values[key].high} maxLength={14}
        onChange={e=>p.change(key,{...p.values[key],high:e.currentTarget.value})}/></label>
    </div>)}
  </fieldset>;
}
