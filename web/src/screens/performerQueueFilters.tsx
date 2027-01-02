import { useId,useRef,useState,type ReactNode } from 'react';
import { SERVICES } from '../dict.ts';
import './performerQueueFilters.css';
type Offer={is_sos?:unknown;brand?:unknown;service?:unknown;distance_km?:unknown};
const finiteKm=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const canonical=(v:unknown)=>typeof v==='string'?v.normalize('NFKC').trim().toLowerCase():'';
function choices(items:Offer[],field:'brand'|'service'){
 const values=new Map<string,string>();
 for(const o of items){
  const value=o[field], key=canonical(value);
  if(key&&typeof value==='string'&&!values.has(key))values.set(key,value.trim());
 }
 return [...values].sort((a,b)=>a[1].localeCompare(b[1],'ru'));
}
export function PerformerQueueFilters<T extends Offer>({items,loading=false,error=false,focusEmptyResult=false,children}:{
 items:T[];loading?:boolean;error?:boolean;focusEmptyResult?:boolean;children:(visible:T[])=>ReactNode;
}){
 const [urgent,setUrgent]=useState(false);
 const [radius,setRadius]=useState('');
 const [brand,setBrand]=useState('');
 const [service,setService]=useState('');
 const id=useId();
 const allOffers=useRef<HTMLButtonElement>(null);
 const brandValues=choices(items,'brand'),serviceValues=choices(items,'service');
 const extraCount=[radius,brand,service].filter(Boolean).length;
 const filtered=urgent||extraCount>0;
 const visible=error||loading?[]:items.filter(o=>(!urgent||o.is_sos===true)
   &&(!radius||finiteKm(o.distance_km)&&o.distance_km<=Number(radius))
   &&(!brand||canonical(o.brand)===brand)
   &&(!service||canonical(o.service)===service));
 return <>
  <div className="performer-queue-filters" role="group" aria-label="Какие заявки показывать">
   <div className="performer-queue-top">
    <div role="group" aria-label="Срочность заявок" className="performer-queue-segments">
     <button ref={allOffers} type="button" className="btn ghost small" aria-pressed={!urgent} onClick={()=>setUrgent(false)}>Все</button>
     <button type="button" className="btn ghost small" aria-pressed={urgent} onClick={()=>setUrgent(true)}>Срочные</button>
    </div>
    <a href="#/work/me/schedule">По записи · график</a>
   </div>
   <details>
    <summary>Ещё фильтры{extraCount>0?' · применено: '+extraCount:''}</summary>
    <div className="performer-queue-more">
     <label htmlFor={id+'-radius'}>Радиус по прямой<select aria-label="Радиус по прямой" id={id+'-radius'} className="field" value={radius} onChange={e=>setRadius(e.target.value)}>
      <option value="">Любой</option>{[10,25,50,100].map(n=><option key={n} value={n}>{n} км</option>)}</select></label>
     <label htmlFor={id+'-service'}>Вид работы<select aria-label="Вид работы" id={id+'-service'} className="field" value={service} onChange={e=>setService(e.target.value)}>
      <option value="">Все виды</option>{serviceValues.map(([key,value])=><option key={key} value={key}>{SERVICES[value]?.name||value}</option>)}
      {service&&!serviceValues.some(([key])=>key===service)&&<option value={service}>Выбранный вид сейчас не встречается</option>}</select></label>
     <label htmlFor={id+'-brand'}>Марка<select aria-label="Марка" id={id+'-brand'} className="field" value={brand} onChange={e=>setBrand(e.target.value)}>
      <option value="">Все марки</option>{brandValues.map(([key,value])=><option key={key} value={key}>{value}</option>)}
      {brand&&!brandValues.some(([key])=>key===brand)&&<option value={brand}>Выбранная марка сейчас не встречается</option>}</select></label>
    </div>
    <p className="note">Фильтр списка; не меняет зону выезда.</p>
    <a href="#/work/filter">Постоянные настройки заявок</a>
   </details>
   {radius&&<p className="note">Заявки без известного расстояния не входят в выбранный радиус.</p>}
   <p className="note">Статус предоплаты в этой ленте пока недоступен.</p>
   <p className="note" role="status" tabIndex={focusEmptyResult&&!error&&!loading&&!visible.length?-1:undefined} data-performer-offer-result={focusEmptyResult&&!error&&!loading&&!visible.length?"empty":undefined}>{error?'Предложения недоступны. Повторите загрузку.':loading?'Загружаем предложения…':visible.length?'Показано '+visible.length+' из '+items.length:items.length?'По этим фильтрам предложений нет.':'Новых предложений пока нет.'}</p>
   {filtered&&<button type="button" className="btn ghost small" onClick={()=>{allOffers.current?.focus();setUrgent(false);setRadius('');setBrand('');setService('');}}>Сбросить фильтры</button>}
  </div>
  {children(visible)}
 </>;
}
