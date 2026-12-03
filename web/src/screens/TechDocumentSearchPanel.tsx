import {useLayoutEffect,useRef,useState} from 'react';
import {api,getToken} from '../api.ts';
import {makeDocumentSearch,validDocumentVehicle,decodeDocumentSearch,decodeDocumentSource,matchLabels,reasonLabels,
  type Audience,type VehicleSelection,type SearchCommand,type SearchResult,type SearchRow,type SourceResult} from './techDocumentSearchView.ts';

type Props={accountId:string;audience:Audience;available:boolean;preview:boolean;vehicle?:VehicleSelection|null;vehicleLabel?:string};
const empty={words:'',system:'',unit:'',componentMake:'',componentModel:''};
const active=()=>!document.hidden&&navigator.onLine!==false;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
/** Existing TechBase host supplies a real server capability and canonical selector
 * result. Never infer keys from garage labels, VIN, aliases or arbitrary input. */
export function TechDocumentSearchPanel(p:Props){
  if(p.available!==true||p.preview!==false||!uuid.test(p.accountId)||
    !['driver','master'].includes(p.audience)||(p.vehicle!=null&&!validDocumentVehicle(p.vehicle)))return null;
  const v=p.vehicle;
  return <Bound key={p.accountId+':'+p.audience+':'+(v?[v.category,v.brandKey,v.modelKey,v.year].join(':'):'none')} {...p}/>;
}
function Bound({audience,vehicle,vehicleLabel}:Props){
  const token=useRef(getToken()),live=useRef(false),revoked=useRef(false),serial=useRef(0);
  const pending=useRef<AbortController|null>(null),expiry=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [fields,setFields]=useState({...empty}),[useVehicle,setUseVehicle]=useState(!!vehicle);
  const [command,setCommand]=useState<SearchCommand|null>(null),[result,setResult]=useState<SearchResult|null>(null);
  const [source,setSource]=useState<SourceResult|null>(null),[sourceId,setSourceId]=useState<string|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const current=()=>live.current&&!revoked.current&&!!token.current&&token.current===getToken()&&active();
  const closeSource=()=>{
    if(expiry.current!==null)clearTimeout(expiry.current);expiry.current=null;setSource(null);setSourceId(null);
  };
  const clear=()=>{
    serial.current++;pending.current?.abort();pending.current=null;closeSource();
    setResult(null);setCommand(null);setBusy(false);setError('');
  };
  useLayoutEffect(()=>{
    live.current=true;
    const invalidate=()=>{revoked.current=true;clear();setFields({...empty});};
    const reset=()=>{clear();setError('Повторите поиск, чтобы проверить актуальность материалов.');};
    const events=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    events.forEach(e=>window.addEventListener(e,invalidate));
    window.addEventListener('offline',reset);window.addEventListener('online',reset);
    document.addEventListener('visibilitychange',reset);
    return ()=>{
      live.current=false;serial.current++;pending.current?.abort();pending.current=null;
      if(expiry.current!==null)clearTimeout(expiry.current);
      events.forEach(e=>window.removeEventListener(e,invalidate));
      window.removeEventListener('offline',reset);window.removeEventListener('online',reset);
      document.removeEventListener('visibilitychange',reset);
    };
  },[]);
  const make=()=>makeDocumentSearch(audience,fields,useVehicle?vehicle??null:null);
  async function search(cmd:SearchCommand){
    if(!current()||pending.current)return;
    const n=++serial.current,c=new AbortController();pending.current=c;
    closeSource();setCommand(cmd);setResult(null);setBusy(true);setError('');
    try{
      const data=decodeDocumentSearch(await api('POST','/api/techbase/documents/search',cmd,{signal:c.signal}),cmd);
      if(!current()||serial.current!==n||c.signal.aborted)return;
      if(!data)throw Error('invalid search response');
      setResult(data);
    }catch{if(current()&&serial.current===n)setError('Не удалось получить разрешённые материалы. Повторите поиск.');}
    finally{if(pending.current===c){pending.current=null;if(current()&&serial.current===n)setBusy(false);}}
  }
  async function open(row:SearchRow){
    if(!current()||pending.current||!result?.records.some(x=>x.id===row.id))return;
    const n=++serial.current,c=new AbortController();pending.current=c;
    closeSource();setSourceId(row.id);setBusy(true);setError('');
    try{
      const data=decodeDocumentSource(await api('POST','/api/techbase/documents/source',{audience,documentId:row.id},{signal:c.signal}),row);
      if(!current()||serial.current!==n||c.signal.aborted)return;
      if(!data)throw Error('invalid source response');
      setSource(data);
      expiry.current=setTimeout(()=>{if(current()&&serial.current===n)closeSource();},60000);
    }catch{if(current()&&serial.current===n){closeSource();setError('Источник больше недоступен или изменился. Обновите результаты поиска.');}}
    finally{if(pending.current===c){pending.current=null;if(current()&&serial.current===n)setBusy(false);}}
  }
  function change(k:keyof typeof empty,value:string){clear();setFields(s=>({...s,[k]:value}));}
  const submit=()=>{const cmd=make();if(cmd)void search(cmd);};
  if(revoked.current)return null;
  return <section className="card stack techbase-filter" aria-label="Расширенный поиск документации">
    <h2>Поиск технической документации</h2>
    <p className="note">Поиск по разрешённым источникам ТехБазы. Не вводите VIN, серийный номер ЭБУ или личные данные в поисковые поля.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();submit();}}>
      {vehicle&&<label><input type="checkbox" checked={useVehicle} disabled={busy}
        onChange={e=>{clear();setUseVehicle(e.target.checked);}}/> Использовать выбранную технику из каталога
        {vehicleLabel?' — '+vehicleLabel:''}</label>}
      <div className="grid2">
        <label className="stack"><b>Ключевые слова</b><input className="field" maxLength={200} disabled={busy} value={fields.words}
          placeholder="Например, Haldex Gen3" onChange={e=>change('words',e.target.value)}/></label>
        <label className="stack"><b>Система (точное название)</b><input className="field" maxLength={120} disabled={busy} value={fields.system}
          placeholder="EBS / ABS" onChange={e=>change('system',e.target.value)}/></label>
        <label className="stack"><b>Узел / модель узла</b><input className="field" maxLength={120} disabled={busy} value={fields.unit}
          onChange={e=>change('unit',e.target.value)}/></label>
        <label className="stack"><b>Производитель агрегата</b><input className="field" maxLength={120} disabled={busy} value={fields.componentMake}
          onChange={e=>change('componentMake',e.target.value)}/></label>
        <label className="stack"><b>Модель агрегата</b><input className="field" maxLength={120} disabled={busy} value={fields.componentModel}
          onChange={e=>change('componentModel',e.target.value)}/></label>
      </div>
      {(!!fields.componentMake!==!!fields.componentModel)&&<span className="note">Укажите и производителя, и модель агрегата.</span>}
      <button className="btn" type="submit" disabled={busy||!make()||!active()}>Найти материалы</button>
    </form>
    {busy&&<div role="status">{sourceId?'Проверяем актуальную редакцию и права…':'Ищем в ТехБазе…'}</div>}
    {error&&<div role="alert" className="banner warn">{error}</div>}
    {result&&current()&&<>
      <div className="between"><b>Разрешённых совпадений: {result.total}</b><span className="note">Страница {result.page}</span></div>
      <p className="note">Выдача ограничена существующим каталогом. Совпадение названия не подтверждает совместимость по VIN или ЭБУ.</p>
      {!result.records.length&&<p>Разрешённых материалов по этому запросу не найдено. Это не означает, что документации не существует.</p>}
      {result.records.map(row=><article key={row.id} className="card stack techbase-document">
        <h3>{row.title}</h3>
        <span className="note">{row.system} · {row.language} · {row.access==='portal'?'Портал производителя / доступ по условиям источника':'Открытая ссылка'}</span>
        <b>{matchLabels[row.match]}</b>
        <span>{row.reasons.map(r=>reasonLabels[r]).join(' · ')}</span>
        <span className="note">Источник: {row.source}. Проверка каталога: {row.reviewedOn}.</span>
        <p>{row.warning}</p>
        <span className="note">Заводская редакция и лицензия на копирование не подтверждены.</span>
        {source?.documentId===row.id? <div className="stack">
          <div className="sub">Редакция записи ТехБазы: {source.techbaseRevision}. Последовательность записи: {source.recordSequence}.</div>
          <div className="note">Это не номер редакции заводского руководства. Доступ к внешнему сайту определяется правообладателем.</div>
          <a className="btn ghost small" href={source.link} target="_blank" rel="noopener noreferrer"
            onClick={e=>{if(!current()){e.preventDefault();closeSource();}}}>Открыть первоисточник</a>
          <button type="button" className="btn ghost small" onClick={closeSource}>Закрыть сведения об источнике</button>
        </div>:<button type="button" className="btn ghost small" disabled={busy} onClick={()=>{void open(row);}}>Проверить редакцию и источник</button>}
      </article>)}
      <div className="between">
        <button type="button" className="btn ghost small" disabled={busy||result.page<=1} onClick={()=>{if(command)void search({...command,page:result.page-1});}}>Назад</button>
        <button type="button" className="btn ghost small" disabled={busy||!result.hasMore} onClick={()=>{if(command)void search({...command,page:result.page+1});}}>Далее</button>
      </div>
    </>}
  </section>;
}
