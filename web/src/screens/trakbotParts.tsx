import {useEffect,useId,useLayoutEffect,useRef,useState,type FormEvent,type KeyboardEvent} from 'react';
import {api,getSessionEpoch} from '../api.ts';
import './trakbotParts.css';
import {TrakBotGuideMascot} from '../trakbotGuideMascot.tsx';

type Part={article:string;manufacturer:string;title:string;make:string;model:string;referenceOnly:boolean};
type Lookup={status:'match'|'clarify'|'not_found';message:string;items:Part[]};
type Input={query:string;make:string;model:string;year:string};
const empty:Input={query:'',make:'',model:'',year:''};
const yearFormatError='Укажите год выпуска четырьмя цифрами (1980–2100) или оставьте поле пустым.';
export type PartVehicleContext={make:string;model:string;year:string;searchCatalog?:(query:string)=>void};
const authEvents=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
const articlePattern=/^[A-Za-z0-9][A-Za-z0-9 ._/-]{1,39}$/;
const sensitive=/\b[A-HJ-NPR-Z0-9]{17}\b|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|[\w.%+-]+@[\w.-]+\.[a-z]{2,}|(?:^|[^\d])(?:\+?7|8)[ ()-]*\d{3}[ ()-]*\d{3}[ ()-]*\d{2}[ ()-]*\d{2}(?!\d)/i;
const label=(v:unknown,n:number,blank=false):v is string=>
  typeof v==='string'&&v.length<=n&&(blank||!!v.trim())&&!/[\x00-\x1f]/.test(v);

function decodeLookup(raw:unknown):Lookup|null {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const r=raw as Record<string,unknown>;
  if((r.status!=='match'&&r.status!=='clarify'&&r.status!=='not_found')||!label(r.message,600)||
    !Array.isArray(r.items)||r.items.length>12||(r.status==='match')!==Boolean(r.items.length))return null;
  const items:Part[]=[];
  for(const item of r.items){
    if(!item||typeof item!=='object'||Array.isArray(item))return null;
    const {article,manufacturer,title,make,model,referenceOnly}=item as Record<string,unknown>;
    if(!label(article,60)||!label(manufacturer,100)||!label(title,250)||
       !label(make,80,true)||!label(model,100,true)||typeof referenceOnly!=='boolean')return null;
    items.push({article,manufacturer,title,make,model,referenceOnly});
  }
  return {status:r.status,message:r.message,items};
}

export function TrakBotParts({onNavigate,surface='chat',vehicle}:{onNavigate?:()=>void;surface?:'chat'|'shop';vehicle?:PartVehicleContext}){
  const [open,setOpen]=useState(false);
  const [dismissed,setDismissed]=useState(false);
  const toggle=useRef<HTMLButtonElement>(null);
  const panel=useId();
  useEffect(()=>{
    const reset=()=>{setOpen(false);setDismissed(true);};
    authEvents.forEach(name=>window.addEventListener(name,reset));
    return ()=>authEvents.forEach(name=>window.removeEventListener(name,reset));
  },[]);
  if(dismissed)return null;
  const shop=surface==='shop';
  const escape=(event:KeyboardEvent<HTMLElement>)=>{
    if(open&&event.key==='Escape'){event.preventDefault();setOpen(false);toggle.current?.focus();}
  };
  if(shop)return <section className="trakbot-shop-card" aria-label="Подбор запчастей" onKeyDown={escape}>
    <div className="trakbot-shop-hero">
      <div className="trakbot-shop-stage" aria-hidden="true">
        <TrakBotGuideMascot pose={open?'point-right':'smile'} size="large" />
      </div>
      <div className="trakbot-shop-copy">
        <span className="trakbot-shop-kicker">TRAKSOS · ТРАКБОТ</span>
        <h2>Помочь найти деталь?</h2>
        <p>Напишите название или артикул. ТракБот проверит справочник.</p>
        <span className="trakbot-shop-example">Например: «перекидка» или «датчик скорости»</span>
      </div>
      <div className="trakbot-shop-actions">
        <button ref={toggle} className="trakbot-shop-primary" type="button" aria-expanded={open} aria-controls={open?panel:undefined}
          onClick={()=>setOpen(!open)}>{open?'Скрыть подбор запчасти':'Давай найдём'}<span aria-hidden="true">{open?'↑':'→'}</span></button>
        {!open&&<button className="trakbot-shop-dismiss" type="button" onClick={()=>setDismissed(true)}
          aria-label="Скрыть подсказку ТракБота">Не сейчас</button>}
      </div>
    </div>
    {open&&<div className="trakbot-shop-workspace"><TrakBotPartsLookup id={panel} onNavigate={onNavigate} vehicle={vehicle} keepFocusVisible/></div>}
  </section>;
  return <section className="card flat stack trakbot-parts-inline" aria-label="Подбор запчастей" onKeyDown={escape}>
    <button ref={toggle} className="btn ghost small" type="button" aria-expanded={open} aria-controls={open?panel:undefined}
      onClick={()=>setOpen(!open)}>{open?'Скрыть подбор запчасти':'Подобрать запчасть'}</button>
    {open&&<TrakBotPartsLookup id={panel} onNavigate={onNavigate} vehicle={vehicle}/>}
  </section>;
}
function TrakBotPartsLookup({id,onNavigate,vehicle,keepFocusVisible=false}:{id:string;onNavigate?:()=>void;vehicle?:PartVehicleContext;keepFocusVisible?:boolean}){
  const [input,setInput]=useState<Input>(()=>vehicle?{...empty,...vehicle}:empty);
  const [result,setResult]=useState<Lookup|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);
  const queryInput=useRef<HTMLInputElement>(null);
  const yearInput=useRef<HTMLInputElement>(null);
  const errorId=useId();
  const cancel=()=>{
    const request=active.current;
    active.current=null;
    request?.abort();
  };
  useEffect(()=>{
    authEvents.forEach(name=>window.addEventListener(name,cancel));
    return ()=>{authEvents.forEach(name=>window.removeEventListener(name,cancel));cancel();};
  },[]);
  useLayoutEffect(()=>{
    const field=queryInput.current;
    if(!field)return;
    field.focus({preventScroll:true});
    // Opening the storefront assistant below the fold must not leave the
    // focused query hidden, especially on a short mobile viewport.
    if(keepFocusVisible){
      const rect=field.getBoundingClientRect(), viewport=window.visualViewport;
      const top=viewport?.offsetTop??0, bottom=top+(viewport?.height??window.innerHeight);
      if(rect.top<top||rect.bottom>bottom)field.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    }
  },[keepFocusVisible]);
  const change=(field:keyof Input,value:string)=>{
    cancel();setResult(null);setBusy(false);setError('');setInput(old=>({...old,[field]:value}));
  };
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(active.current)return;
    const query=input.query.trim(),make=input.make.trim(),model=input.model.trim(),year=input.year.trim();
    if(query.length<2){setError('Впишите название детали или артикул.');queryInput.current?.focus();return;}
    if([query,make,model].some(v=>sensitive.test(v))){
      setError('Уберите VIN, контакты и номера заявок. Для поиска достаточно названия детали или артикула.');
      return;
    }
    if(vehicle?.searchCatalog){vehicle.searchCatalog(query);return;}
    const modelYear=year?Number(year):undefined;
    if(modelYear!==undefined&&(!/^\d{4}$/.test(year)||modelYear<1980||modelYear>2100)){setError(yearFormatError);if(yearInput.current){yearInput.current.closest('details')?.setAttribute('open','');yearInput.current.focus();}return;}
    const controller=new AbortController(),epoch=getSessionEpoch();
    active.current=controller;setResult(null);setError('');setBusy(true);
    const current=()=>active.current===controller&&!controller.signal.aborted&&getSessionEpoch()===epoch;
    try{
      const data=await api<unknown>('POST','/api/trakbot/parts/lookup',{
        query,...(make?{make}:{}),...(model?{model}:{}),...(modelYear===undefined?{}:{year:modelYear}),
      },{signal:controller.signal});
      if(!current())return;
      const decoded=decodeLookup(data);
      if(!decoded){setError('Не удалось подтвердить результат подбора. Попробуйте ещё раз.');return;}
      setResult(decoded);
    }catch{
      if(current())setError('Не удалось выполнить подбор. Попробуйте ещё раз.');
    }finally{
      if(current()){active.current=null;setBusy(false);}
    }
  }
  return <div id={id} className="stack">
    {vehicle?.make&&<p className="note">Из выбранной машины: {[vehicle.make,vehicle.model,vehicle.year].filter(Boolean).join(' ')}.</p>}
    {vehicle?.searchCatalog?<p className="note">Покажем только подтверждённые детали в каталоге ниже.</p>:<p className="note">Введите название детали или артикул. Не присылайте VIN, телефон и другие личные данные. Подбор справочный, без цен и остатков.</p>}
    <form className="stack" aria-label="Найти запчасть по справочнику" onSubmit={submit}>
      <label className="stack">Название детали или артикул
        <input ref={queryInput} className="field" maxLength={120} value={input.query} autoComplete="off"
          aria-describedby={error&&error!==yearFormatError?errorId:undefined} onChange={event=>change('query',event.target.value)}/>
      </label>
      {!vehicle?.searchCatalog&&<details>
        <summary>Уточнить машину (необязательно)</summary>
        <div className="stack">
          <label className="stack">Марка машины для подбора<input className="field" maxLength={60}
            autoComplete="off" value={input.make} onChange={event=>change('make',event.target.value)}/></label>
          <label className="stack">Модель машины для подбора<input className="field" maxLength={60}
            autoComplete="off" value={input.model} onChange={event=>change('model',event.target.value)}/></label>
          <label className="stack">Год машины для подбора<input ref={yearInput} className="field" inputMode="numeric"
            autoComplete="off" value={input.year} aria-invalid={error===yearFormatError||undefined}
            aria-describedby={error===yearFormatError?errorId:undefined} onChange={event=>change('year',event.target.value)}/></label>
        </div>
      </details>}
      <button className="btn small" type="submit" disabled={busy}>Найти запчасть</button>
    </form>
    {busy&&<p role="status" className="note">Проверяем справочник…</p>}
    {error&&<p id={errorId} role="alert" className="note">{error}</p>}
    {result&&<div className="stack">
      {result.status==='match'&&<small className="note">По каталогу</small>}
      <p role="status">{result.message}</p>
      {result.status==='match'&&<ul className="stack" aria-label="Найденные справочные детали"
        style={{margin:0,paddingInlineStart:'1.2em',overflowWrap:'anywhere'}}>
        {result.items.map((row,index)=><li key={row.manufacturer+':'+row.article+':'+index} className="stack">
          <strong>{row.title}</strong>
          <span>{row.manufacturer} · <code>{row.article}</code></span>
          {[row.make,row.model].some(Boolean)&&<span className="note">В справочнике: {[row.make,row.model].filter(Boolean).join(' · ')}</span>}
          <span className="note">{row.referenceOnly?'Справочная деталь. ':''}Совместимость с вашей машиной не подтверждена.</span>
          {articlePattern.test(row.article)&&<a className="btn ghost small"
            href={'#/shop?article='+encodeURIComponent(row.article)} onClick={onNavigate}>Проверить артикул в магазине</a>}
        </li>)}
      </ul>}
    </div>}
  </div>;
}
