import { useEffect, useState } from 'react';
import { get } from '../api.ts';
import {clearTechScope,exactSpnFmi,spnFmiInputHint,techSearchHint,changeTechModel,type TechScope} from './techBaseSearchPresentation20261209.ts';
type Audience='driver'|'master';
type Kind='truck'|'trailer'|'component';
type Association={id:string;vehicle_kind:Kind;vehicle_make:string;vehicle_model:string;generation:string;year_from:number|null;year_to:number|null;component_variant:string;system_name:string;evidence_url?:string|null};
type Entry={id:string;revision:string;protocol:string;make:string;ecu:string;code:string;title_en:string;title_ru:string|null;detail_en:string|null;detail_ru:string|null;source_url:string;applicability:Association[]};
type Group={id:string;system:string|null;make:string;ecu:string;variant:string|null;protocol:string;count:number};
type Result={records:Entry[];page:number;total:number;unfilteredTotal:number;groups:Group[];hasMore:boolean};
export function TechBaseDtc({audience,initialMake,initialModel,initialYear=null,initialKind='truck',scope,onScopeChange,optionsFor,canonicalMake,vehicleSearchRequest=0}:{audience:Audience;initialMake:string;initialModel:string;initialYear?:number|null;initialKind?:Kind;scope?:TechScope;onScopeChange?:(s:TechScope)=>void;optionsFor?:(kind:Kind,make:string)=>{makes:string[];models:string[]};canonicalMake?:(make:string)=>string;vehicleSearchRequest?:number}){
  const [code,setCode]=useState('');
  const [codeMode,setCodeMode]=useState<'exact'|'spn'>('exact'),[spn,setSpn]=useState(''),[fmi,setFmi]=useState('');
  const [localScope,setLocalScope]=useState<TechScope>({kind:initialKind,make:initialMake,model:initialModel,year:initialYear?String(initialYear):''});
  const current=scope??localScope;
  const {kind,make,model,year}=current;
  const [extra,setExtra]=useState({key:'',generation:'',variant:''});
  const contextKey=JSON.stringify([kind,make,model,year]);
  const generation=extra.key===contextKey?extra.generation:'',variant=extra.key===contextKey?extra.variant:'';
  useEffect(()=>{setExtra(old=>old.key===contextKey?old:{key:contextKey,generation:'',variant:''});},[contextKey]);
  const update=(next:TechScope)=>{if(JSON.stringify([next.kind,next.make,next.model,next.year])!==contextKey)setExtra({key:'',generation:'',variant:''});if(onScopeChange)onScopeChange(next);else setLocalScope(next);};
  const options=optionsFor?.(kind,make)??{makes:[],models:[]};
  const exactCode=codeMode==='spn'?exactSpnFmi(spn,fmi):code.trim();
  const [filterVehicle,setFilterVehicle]=useState(!!initialMake);
  useEffect(()=>{if(make.trim())setFilterVehicle(true);},[kind,make,model,year]);
  useEffect(()=>{if(vehicleSearchRequest>0)setFilterVehicle(true);},[vehicleSearchRequest]);
  const [search,setSearch]=useState<{query:string;page:number;attempt:number;group:string}|null>(null);
  const [data,setData]=useState<Result|null>(null);
  const [lastSuccess,setLastSuccess]=useState<{query:string;page:number;attempt:number;group:string}|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  useEffect(()=>{
    if(!search)return;
    let active=true;
    const params=new URLSearchParams(search.query);params.set('page',String(search.page));if(search.group)params.set('group',search.group);
    setLoading(true);setError('');
    get('/api/techbase/dtc?'+params.toString()).then((r:Result)=>{
      if(!r||!Array.isArray(r.records)||!Number.isInteger(r.total)||!Number.isInteger(r.page)||!Number.isInteger(r.unfilteredTotal)||!Array.isArray(r.groups)||r.groups.some(g=>!g||typeof g.id!=='string'||!Number.isInteger(g.count))||typeof r.hasMore!=='boolean'||r.records.some(x=>!x||!Array.isArray(x.applicability)||typeof x.id!=='string'))throw Error('invalid_dtc');
      if(active){setData(r);setLastSuccess(search);}
    }).catch(()=>{if(active)setError('Не удалось получить расшифровки. Повторите поиск.');})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[search]);
  function queryParams(){
    const p=new URLSearchParams({audience});
    if(exactCode)p.set('code',exactCode);
    if(filterVehicle){
      p.set('kind',kind);p.set('make',(canonicalMake?.(make)??make).trim());p.set('model',model.trim());
      if(year.trim())p.set('year',year.trim());
      if(generation.trim())p.set('generation',generation.trim());
      if(variant.trim())p.set('variant',variant.trim());
    }
    return p.toString();
  }
  const dirty=!!search&&search.query!==queryParams();
  // Keep the full published record and revision intact. Only label the
  // associations satisfying this submitted scope; other variants are separate.
  function associationMatches(a:Association){
    if(!search||!filterVehicle)return true;
    const p=new URLSearchParams(search.query);
    const same=(x:string,y:string|null)=>!!y&&x.toLowerCase()===y.toLowerCase();
    const y=p.get('year'),g=p.get('generation'),v=p.get('variant');
    return a.vehicle_kind===p.get('kind')&&same(a.vehicle_make,p.get('make'))&&same(a.vehicle_model,p.get('model'))
      &&(!g||same(a.generation,g))&&(!v||same(a.component_variant,v))
      &&(!y||(a.year_from!==null&&a.year_to!==null&&Number(y)>=a.year_from&&Number(y)<=a.year_to));
  }
  function submit(){
    setData(null);setLastSuccess(null);setSearch(old=>({query:queryParams(),page:1,attempt:(old?.attempt??0)+1,group:''}));
  }
  function page(n:number){setSearch(old=>old?{...old,page:n}:null);}
  function selectGroup(group:string){setSearch(old=>old?{...old,group,page:1}:null);}
  const validYear=!year||(/^\d{4}$/.test(year)&&Number(year)>=1900&&Number(year)<=2100);
  const hint=techSearchHint(filterVehicle,make,model,validYear,exactCode);
  const spnHint=codeMode==='spn'?spnFmiInputHint(spn,fmi):'';
  const valid=!hint&&!spnHint&&(codeMode!=='spn'||!!exactCode);
  const stale=!!data&&!!lastSuccess&&!!search&&(lastSuccess.page!==search.page||lastSuccess.group!==search.group||lastSuccess.attempt!==search.attempt);
  const visibleData=data&&lastSuccess?.query===search?.query?data:null;
  return <section className="card stack techbase-filter" aria-label="Коды неисправностей">
    <h2>Коды неисправностей</h2>
    <p className="note">Единая ТехБаза. Поиск по точному коду или модели. Для совместимости проверьте установленный ЭБУ.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();if(valid)submit();}}>
      <label className="stack"><b>Формат поиска кода</b><select className="field" value={codeMode} onChange={e=>setCodeMode(e.target.value as 'exact'|'spn')}><option value="exact">Точный код производителя</option><option value="spn">SPN:FMI (запись через двоеточие)</option></select></label>
      {codeMode==='exact'?<label className="stack"><b>Код ошибки</b><input className="field" maxLength={120} value={code} onChange={e=>setCode(e.target.value)} placeholder="P0087, 110:0 или код ЭБУ"/></label>:<div className="grid2"><label className="stack"><b>SPN</b><input className="field" inputMode="numeric" aria-invalid={!!spnHint&&(!/^\d{1,6}$/.test(spn)||Number(spn)>524287)} value={spn} onChange={e=>setSpn(e.target.value)}/></label><label className="stack"><b>FMI</b><input className="field" inputMode="numeric" aria-invalid={!!spnHint&&(!/^\d{1,2}$/.test(fmi)||Number(fmi)>31)} value={fmi} onChange={e=>setFmi(e.target.value)}/></label><p className="note">Ищем точную запись {exactCode||'SPN:FMI'}. Проверьте протокол в результате; коды производителя не преобразуются.</p></div>}
      <label><input type="checkbox" checked={filterVehicle} onChange={e=>setFilterVehicle(e.target.checked)}/> Поиск по модели техники</label>
      {filterVehicle&&<div className="grid2">
        <label className="stack"><b>Тип техники</b><select className="field" value={kind} onChange={e=>update(clearTechScope(current,e.target.value as Kind))}><option value="truck">Грузовик</option><option value="trailer">Прицеп</option><option value="component">Агрегат</option></select></label>
        <label className="stack"><b>Марка</b><input className="field" list="techbase-code-makes" maxLength={120} value={make} onChange={e=>update({...current,make:e.target.value,model:'',year:''})}/><datalist id="techbase-code-makes">{options.makes.map(v=><option key={v} value={v}/>)}</datalist></label>
        <label className="stack"><b>Модель</b><input className="field" list="techbase-code-models" maxLength={120} value={model} onChange={e=>update(changeTechModel(current,e.target.value))}/><datalist id="techbase-code-models">{options.models.map(v=><option key={v} value={v}/>)}</datalist></label>
        <label className="stack"><b>Год выпуска</b><input className="field" inputMode="numeric" maxLength={4} value={year} aria-invalid={!validYear} onChange={e=>update({...current,year:e.target.value})}/></label>
        <label className="stack"><b>Поколение (если известно)</b><input className="field" maxLength={120} value={generation} onChange={e=>setExtra({key:contextKey,generation:e.target.value,variant})}/></label>
        <label className="stack"><b>Вариант ЭБУ (если известен)</b><input className="field" maxLength={120} value={variant} onChange={e=>setExtra({key:contextKey,generation,variant:e.target.value})}/></label>
        <p className="note">При указании года или варианта ищем только записи с подтверждённой связью. Без уточнений это список кандидатов, а не подтверждение совместимости.</p>
      </div>}
      {hint&&<p className="note" role="status">{hint}</p>}
      {spnHint&&<p className="note" role="status">{spnHint} Код не сокращается автоматически. Неверный код не отправляется.</p>}
      {filterVehicle&&exactCode&&(!make.trim()||!model.trim()||!validYear)&&<button type="button" className="btn ghost small" onClick={()=>setFilterVehicle(false)}>Искать этот код без модели</button>}
      <button type="submit" className="btn" disabled={!valid||(loading&&!dirty)}>Найти расшифровку</button>
    </form>
    {dirty&&<p role="status" className="note">Условия изменены. Нажмите «Найти расшифровку», чтобы обновить результаты.</p>}
    {loading&&!dirty&&<p role="status">Ищем в ТехБазе…</p>}
    {error&&!dirty&&<div role="alert" className="banner warn">{error}<button type="button" className="btn ghost small" onClick={()=>setSearch(old=>old?{...old,attempt:old.attempt+1}:null)}>Повторить поиск</button>{search?.group&&<button type="button" className="btn ghost small" onClick={()=>selectGroup('')}>Снять фильтр блока</button>}{lastSuccess&&stale&&<button type="button" className="btn ghost small" onClick={()=>{setSearch({...lastSuccess,attempt:(search?.attempt??0)+1});}}>Вернуться к странице {lastSuccess.page}</button>}</div>}
    {visibleData&&data&&!dirty&&<div className="stack">
      {stale&&<p className="note" role="status">Предыдущая выдача, страница {data.page}. {loading?'Новая выдача загружается.':'Не удалось обновить выдачу.'} Показанные записи не являются результатом новых условий блока или страницы.</p>}
      <div className="between"><b>Найдено: {data.total}</b><span className="note">{stale?'Предыдущая страница ':'Страница '}{data.page}</span></div>
      <p className="note">{filterVehicle?'Кандидаты по выбранной модели; проверяйте поколение, год и маркировку ЭБУ.':'Общий поиск по коду: применимость к вашей машине не подтверждена.'}</p>
      {(data.groups.length>0||!!search?.group)&&<label className="stack"><b>Система / электронный блок</b>
        <select className="field" value={search?.group||''} onChange={e=>selectGroup(e.target.value)}>
          <option value="">Все коды ({data.unfilteredTotal})</option>
          {data.groups.map(g=><option key={g.id} value={g.id}>{g.system||'Система не подтверждена'} · {g.make} · {g.ecu||'Общий код'}{g.variant?' / '+g.variant:''} · {g.protocol} ({g.count})</option>)}
          {!!search?.group&&!data.groups.some(g=>g.id===search.group)&&<option value={search.group}>Группа больше недоступна</option>}
        </select>
        <span className="note">Одна ошибка может относиться к нескольким системам. Сумма групп не равна количеству уникальных кодов.</span>
      </label>}
      {!data.records.length&&<p>Опубликованных расшифровок для этого запроса пока нет. Это не означает отсутствие неисправности.</p>}
      {data.records.map(r=><article key={r.id} className="card stack techbase-document">
        <h3>{r.code} — <span lang={r.title_ru?'ru':'en'}>{r.title_ru||r.title_en}</span></h3>
        <span className="note">{r.protocol} · {r.make} · {r.ecu||'Общий код'}{r.revision&&<> · Редакция: <span style={{overflowWrap:'anywhere'}}>{r.revision}</span></>}</span>
        {!r.detail_ru&&r.detail_en&&<span className="note">Оригинал на английском</span>}
        {(r.detail_ru||r.detail_en)&&<p lang={r.detail_ru?'ru':'en'} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{r.detail_ru||r.detail_en}</p>}
        {r.applicability.length>0?<details><summary>Применимость по источнику ({r.applicability.length})</summary>
          {r.applicability.map(a=><p key={a.id}>{filterVehicle&&(associationMatches(a)?'Совпадает с условиями: ':'Другая применимость: ')}{a.vehicle_make} {a.vehicle_model} · {a.system_name}{a.generation?' · '+a.generation:''}{a.component_variant?' · ЭБУ '+a.component_variant:''}{a.year_from!==null||a.year_to!==null?' · '+(a.year_from??'?')+'–'+(a.year_to??'?'):''}{a.evidence_url&&<><span className="note" style={{display:'block',overflowWrap:'anywhere'}}>Основание этой привязки: {a.evidence_url}</span></>}</p>)}
        </details>:<p className="note">Привязка к конкретной модели не подтверждена.</p>}
        <span className="note">Источник: {r.source_url}</span>
      </article>)}
      <div className="between"><button className="btn ghost small" disabled={loading||stale||data.page<=1} onClick={()=>page(data.page-1)}>Назад</button><button className="btn ghost small" disabled={loading||stale||!data.hasMore} onClick={()=>page(data.page+1)}>Далее</button></div>
    </div>}
  </section>;
}
