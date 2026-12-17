import {TechBaseRepairDetail} from './techBaseRepairDetail.tsx';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { keepQueueControlVisible } from './queueControlVisibility20261211.ts';
import { ApiError, get } from '../api.ts';
import { techMaterialPath } from './techMaterialVersion.tsx';
import { Discussion, discussionForCard } from './techDtcDiscussion.tsx';
import {clearTechScope,exactSpnFmi,validTechSpn,validTechFmi,techSearchHint,dtcAssociationPrefix,type TechScope} from './techBaseSearchPresentation20261209.ts';
type Audience='driver'|'master';
type Kind='truck'|'trailer'|'component';
type Association={id:string;vehicle_kind:Kind;vehicle_make:string;vehicle_model:string;generation:string;year_from:number|null;year_to:number|null;component_variant:string;system_name:string};
type Entry={id:string;revision:string;protocol:string;make:string;ecu:string;code:string;title_en:string;title_ru:string|null;detail_en:string|null;detail_ru:string|null;applicability:Association[]; discussion?:unknown; relatedMaterials?:{id:string;version:string;label:string}[]};
type Group={id:string;system:string|null;make:string;ecu:string;variant:string|null;protocol:string;count:number};
type Result={records:Entry[];page:number;total:number;unfilteredTotal:number;groups:Group[];hasMore:boolean};
// Provenance remains in the catalogue for review, not as the reader's answer.
const readerText=(value:string|null|undefined)=>(value??'')
  .replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\s]+\)/gi,'$1')
  .replace(/(?:https?:\/\/|\bwww\.)[^\s<>]+/gi,'')
  .replace(/[ \t]+$/gm,'').trim();

export function TechBaseDtc({audience,initialMake,initialModel,initialYear=null,initialKind='truck',scope,scopeRequest=0,onScopeChange,optionsFor,canonicalMake,garageContextLabel,fixedOrderVehicle=false}:{audience:Audience;initialMake:string;initialModel:string;initialYear?:number|null;initialKind?:Kind;scope?:TechScope;scopeRequest?:number;onScopeChange?:(s:TechScope)=>void;optionsFor?:(kind:Kind,make:string)=>{makes:string[];models:string[]};canonicalMake?:(make:string)=>string;garageContextLabel?:string;fixedOrderVehicle?:boolean}){
  const [code,setCode]=useState('');
  const [codeMode,setCodeMode]=useState<'exact'|'spn'>('exact'),[spn,setSpn]=useState(''),[fmi,setFmi]=useState('');
  const [localScope,setLocalScope]=useState<TechScope>({kind:initialKind,make:initialMake,model:initialModel,year:initialYear?String(initialYear):''});
  const current:TechScope=fixedOrderVehicle?{kind:initialKind,make:initialMake,model:initialModel,year:initialYear?String(initialYear):''}:scope??localScope;
  const {kind,make,model,year}=current;
  const [extra,setExtra]=useState({key:'',generation:'',variant:''});
  const contextKey=JSON.stringify([kind,make,model]);
  const generation=extra.key===contextKey?extra.generation:'',variant=extra.key===contextKey?extra.variant:'';
  const [scopeNotice,setScopeNotice]=useState('');
  const update=(next:TechScope)=>{
    setScopeNotice('');
    if(onScopeChange)onScopeChange(next);else setLocalScope(next);
  };
  const changeModel=(next:string)=>{
    update({...current,model:next,year:''});
    if(garageContextLabel)setScopeNotice('Ручной поиск: выбранная машина из гаража больше не используется. Укажите год новой модели, если он известен.');
    else if(year)setScopeNotice('Год прежней модели снят. Укажите год новой модели, если он известен.');
    else if(scopeNotice)setScopeNotice(scopeNotice);
  };
  const options=optionsFor?.(kind,make)??{makes:[],models:[]};
  const isSpn=codeMode==='spn';
  const exactPair=isSpn?exactSpnFmi(spn,fmi):'';
  const pairStarted=isSpn&&(spn!==''||fmi!=='');
  const validSpn=validTechSpn(spn),validFmi=validTechFmi(fmi);
  const malformedPair=pairStarted&&(!validSpn||(fmi!==''&&!validFmi)||(fixedOrderVehicle&&!validFmi));
  const hasCode=isSpn?!malformedPair&&validSpn:!!code.trim();
  const codeCriterion=isSpn?(hasCode?(exactPair||String(Number(spn))):''):code.trim();

  const [filterVehicle,setFilterVehicle]=useState(!!initialMake);
  useEffect(()=>{if(make.trim())setFilterVehicle(true);},[kind,make,model,year]);
  const [search,setSearch]=useState<{query:string;page:number;attempt:number;group:string}|null>(null);
  const [data,setData]=useState<Result|null>(null);
  const lastConfirmedPage=useRef<{query:string;page:number;group:string}|null>(null);
  const [transientReadFailed,setTransientReadFailed]=useState(false);
  const [groupSnapshot,setGroupSnapshot]=useState<{query:string;groups:Group[];unfilteredTotal:number}|null>(null);
  const resultFocus=useRef<HTMLHeadingElement>(null), retryFocus=useRef<HTMLButtonElement>(null), groupFocus=useRef<HTMLSelectElement>(null);
  const pendingFocus=useRef<'result'|'group'|null>(null);
  const queryFocus=useRef<HTMLInputElement>(null);
  const pagingOrigin=useRef<HTMLButtonElement|null>(null);
  const [pageCarry,setPageCarry]=useState<{page:number;hasMore:boolean;target:number}|null>(null);
  const submitByPointer=useRef(false);
  const pendingSubmit=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    const cancel=(e:FocusEvent)=>{
      if(pendingSubmit.current&&e.target!==pendingSubmit.current)pendingSubmit.current=null;
      if(pagingOrigin.current&&e.target!==pagingOrigin.current)pagingOrigin.current=null;
    };
    document.addEventListener('focusin',cancel);
    return ()=>document.removeEventListener('focusin',cancel);
  },[]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const seenScopeRequest=useRef(scopeRequest);
  useLayoutEffect(()=>{
    if(seenScopeRequest.current===scopeRequest)return;
    seenScopeRequest.current=scopeRequest;
    // The explicit Materials action starts a fresh scoped search, but must
    // leave entered code untouched and never send the request on its own.
    setFilterVehicle(true);setScopeNotice('');
    setExtra({key:'',generation:'',variant:''});
    pendingFocus.current=null;pendingSubmit.current=null;pagingOrigin.current=null;setPageCarry(null);
    lastConfirmedPage.current=null;setTransientReadFailed(false);setGroupSnapshot(null);setSearch(null);setData(null);setError('');setLoading(false);
  },[scopeRequest]);
  useEffect(()=>{
    if(!search)return;
    let active=true;
    const params=new URLSearchParams(search.query);params.set('page',String(search.page));if(search.group)params.set('group',search.group);
    setLoading(true);setError('');setData(null);setTransientReadFailed(false);
    get('/api/techbase/dtc?'+params.toString()).then((r:Result)=>{
      if(!r||!Array.isArray(r.records)||!Number.isInteger(r.total)||!Number.isInteger(r.page)||!Number.isInteger(r.unfilteredTotal)||!Array.isArray(r.groups)||r.groups.some(g=>!g||typeof g.id!=='string'||(g.system!==null&&typeof g.system!=='string')||!Number.isInteger(g.count))||typeof r.hasMore!=='boolean'||r.records.some(x=>!x||!Array.isArray(x.applicability)||typeof x.id!=='string'))throw Error('invalid_dtc');
      if(active){
        setData(r);
        setGroupSnapshot({query:search.query,groups:r.groups,unfilteredTotal:r.unfilteredTotal});
        if(r.page===search.page&&(r.page===1||r.records.length>0))
          lastConfirmedPage.current={query:search.query,page:r.page,group:search.group};
      }
    }).catch(cause=>{if(active){
      const serverFailure=cause instanceof ApiError&&cause.status>=500&&cause.status<=599;
      const connectionFailure=cause instanceof ApiError&&cause.status===0&&cause.code==='network';
      setTransientReadFailed(serverFailure||connectionFailure);
      if(!serverFailure)setGroupSnapshot(null);
      if(!serverFailure&&!connectionFailure)lastConfirmedPage.current=null;
      setError('Не удалось получить расшифровки. Повторите поиск.');
    }})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[search]);
  function queryParams(){
    const p=new URLSearchParams({audience});
    if(hasCode){
      if(isSpn&&exactPair){p.set('code',exactPair);p.set('protocol','J1939');}
      else if(isSpn)p.set('spn',String(Number(spn)));
      else p.set('code',code.trim());
    }
    if(fixedOrderVehicle||filterVehicle){
      p.set('kind',kind);p.set('make',(canonicalMake?.(make)??make).trim());p.set('model',model.trim());
      if(year.trim())p.set('year',year.trim());
      if(generation.trim())p.set('generation',generation.trim());
      if(variant.trim())p.set('variant',variant.trim());
    }
    return p.toString();
  }
  const dirty=!!search&&(malformedPair||search.query!==queryParams());
  const groupData=groupSnapshot?.query===search?.query&&!dirty?groupSnapshot:null;
  useLayoutEffect(()=>{
    if(dirty){pendingFocus.current=null;pendingSubmit.current=null;pagingOrigin.current=null;if(pageCarry)setPageCarry(null);return;}
    if(pageCarry){
      const origin=pagingOrigin.current;
      if(loading){
        if(origin&&document.activeElement===origin)keepQueueControlVisible(origin);
        return;
      }
      pagingOrigin.current=null;setPageCarry(null);
      const active=document.activeElement;
      if(!origin||(active!==origin&&!(active===document.body&&(!origin.isConnected||origin.disabled))))return;
      const target=error?retryFocus.current:resultFocus.current;
      if(target){
        target.focus({preventScroll:true});
        target.scrollIntoView({block:'center',behavior:'instant'});
        keepQueueControlVisible(target);
      }
      return;
    }
    if(!data&&!error)return;
    const origin=pendingSubmit.current;
    pendingSubmit.current=null;
    if(origin){
      if(document.activeElement!==origin||origin.closest('[hidden]'))return;
      const target=error?retryFocus.current:resultFocus.current;
      if(target){
        target.focus({preventScroll:true});
        target.scrollIntoView({block:'center',behavior:'instant'});
      }
      return;
    }
    if(!pendingFocus.current)return;
    const target=pendingFocus.current;pendingFocus.current=null;
    if(document.activeElement!==document.body)return;
    const control=error?retryFocus.current:target==='group'?groupFocus.current??resultFocus.current:resultFocus.current;
    control?.focus();
  },[data,dirty,error,loading,pageCarry]);
  // Keep the full published record and revision intact. Only label the
  // associations satisfying this submitted scope; other variants are separate.
  function associationMatches(a:Association){
    if(!search||(!fixedOrderVehicle&&!filterVehicle))return true;
    const p=new URLSearchParams(search.query);
    const same=(x:string,y:string|null)=>!!y&&x.toLowerCase()===y.toLowerCase();
    const y=p.get('year'),g=p.get('generation'),v=p.get('variant');
    return a.vehicle_kind===p.get('kind')&&same(a.vehicle_make,p.get('make'))&&same(a.vehicle_model,p.get('model'))
      &&(!g||same(a.generation,g))&&(!v||same(a.component_variant,v))
      &&(!y||(a.year_from!==null&&a.year_to!==null&&Number(y)>=a.year_from&&Number(y)<=a.year_to));
  }
  function submit(origin:HTMLElement|null){
    pendingFocus.current=null;pendingSubmit.current=origin;pagingOrigin.current=null;setPageCarry(null);
    setGroupSnapshot(null);setData(null);setError('');setLoading(true);
    lastConfirmedPage.current=null;setTransientReadFailed(false);
    setSearch(old=>({query:queryParams(),page:1,attempt:(old?.attempt??0)+1,group:''}));
  }
  function prepare(target:'result'|'group'){
    pendingSubmit.current=null;pendingFocus.current=target;pagingOrigin.current=null;setPageCarry(null);
    setData(null);setError('');setLoading(true);
  }
  function page(n:number,event?:MouseEvent<HTMLButtonElement>){
    if(loading||!data)return;
    const last=data;
    prepare('result');
    if(event){
      // Keep navigation and one way back to criteria, not stale records or counts.
      pendingFocus.current=null;
      pagingOrigin.current=event.detail===0&&document.activeElement===event.currentTarget?event.currentTarget:null;
      setPageCarry({page:last.page,hasMore:last.hasMore,target:n});
    }
    setSearch(old=>old?{...old,page:n}:null);
  }
  function focusQuery(){
    const target=queryFocus.current;
    if(!target)return;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center',behavior:'instant'});
    keepQueueControlVisible(target);
  }
  function selectGroup(group:string){prepare('group');setSearch(old=>old?{...old,group,page:1}:null);}
  function retry(){prepare('result');setSearch(old=>old?{...old,attempt:old.attempt+1}:null);}
  const confirmed=lastConfirmedPage.current;
  const recovery=error&&!loading&&!dirty&&transientReadFailed&&search&&confirmed?.query===search.query&&
    (confirmed.page!==search.page||confirmed.group!==search.group)?confirmed:null;
  function recoverConfirmedPage(){
    if(!recovery)return;
    prepare('result');
    setSearch(old=>old?{...old,page:recovery.page,group:recovery.group,attempt:old.attempt+1}:null);
  }
  const selectedSystem=search?.group?data?.groups.find(g=>g.id===search.group)?.system:undefined;
  const pageOutOfRange=!!data&&data.page>1&&data.total>0&&!data.records.length;
  const pagination=!dirty?(data??pageCarry):null;

  const validYear=!year||(/^\d{4}$/.test(year)&&Number(year)>=1900&&Number(year)<=2100);
  const hint=malformedPair?'':fixedOrderVehicle&&!hasCode?'Введите полный код с экрана диагностики.':
    !fixedOrderVehicle&&!filterVehicle&&!hasCode&&isSpn?'Введите SPN. FMI можно оставить пустым.':
    techSearchHint(fixedOrderVehicle||filterVehicle,make,model,validYear,codeCriterion);
  const valid=!hint&&!malformedPair;
  const submitLabel=!fixedOrderVehicle&&filterVehicle&&!hasCode&&!pairStarted?'Показать коды модели':'Найти расшифровку';
  return <section className="card stack techbase-filter" aria-label="Коды неисправностей">
    <h2>Коды неисправностей</h2>
    <p className="note">{fixedOrderVehicle?'Ищем по машине из заявки: '+[make,model,year].join(' · ')+'. Сверьте блок в результате.':'Единая ТехБаза. Поиск по точному коду, SPN/FMI или модели. Для совместимости проверьте установленный ЭБУ.'}</p>
    <form className="stack" onSubmit={e=>{
      e.preventDefault();
      const pointer=submitByPointer.current;submitByPointer.current=false;
      if(!valid||(loading&&!dirty))return;
      const origin=document.activeElement;
      submit(!pointer&&origin instanceof HTMLElement&&e.currentTarget.contains(origin)?origin:null);
    }}>
      <label className="stack"><b>Формат поиска кода</b><select className="field" value={codeMode} onChange={e=>setCodeMode(e.target.value as 'exact'|'spn')}><option value="exact">Точный код производителя</option><option value="spn">SPN:FMI — два поля</option></select></label>
      {codeMode==='exact'?<label className="stack"><b>Код ошибки</b><input className="field" ref={queryFocus} maxLength={120} value={code} onChange={e=>setCode(e.target.value)} placeholder="P0087, 110:0 или код ЭБУ"/></label>:<div className="grid2"><label className="stack"><b>SPN</b><input className="field" ref={queryFocus} inputMode="numeric" aria-invalid={pairStarted&&!validSpn} aria-describedby="dtc-pair-hint" value={spn} onChange={e=>setSpn(e.target.value)}/></label><label className="stack"><b>FMI</b><input className="field" inputMode="numeric" aria-invalid={pairStarted&&(fixedOrderVehicle||fmi!=='')&&!validFmi} aria-describedby="dtc-pair-hint" value={fmi} onChange={e=>setFmi(e.target.value)}/></label><p id="dtc-pair-hint" className={malformedPair?'err':'note'} role={malformedPair?'status':undefined}>
        {malformedPair?'SPN: 0–524287; FMI: 0–31'+(fixedOrderVehicle?' (обязателен для заявки)':' (если указан)')+'. Запрос не отправлен.'
          :exactPair?'Точный код: '+exactPair+' (J1939). Проверьте ЭБУ.'
          :hasCode?'Ищем варианты J1939 с этим SPN. Чтобы сузить список, укажите FMI.'
          :fixedOrderVehicle?'Для поиска по заявке введите SPN и FMI.'
          :filterVehicle?'Введите SPN или оставьте оба поля пустыми для списка кодов модели.'
          :'Введите SPN. FMI можно оставить пустым.'}
      </p></div>}
      {!fixedOrderVehicle&&<label><input type="checkbox" checked={filterVehicle} onChange={e=>setFilterVehicle(e.target.checked)}/> Поиск по модели техники</label>}
      {(fixedOrderVehicle||filterVehicle)&&<div className="grid2">
        {!fixedOrderVehicle&&<><label className="stack"><b>Тип техники</b><select className="field" value={kind} onChange={e=>update(clearTechScope(current,e.target.value as Kind))}><option value="truck">Грузовик</option><option value="trailer">Прицеп</option><option value="component">Агрегат</option></select></label>
        <label className="stack"><b>Марка</b><input className="field" list="techbase-code-makes" maxLength={120} value={make} onChange={e=>update({...current,make:e.target.value,model:'',year:''})}/><datalist id="techbase-code-makes">{options.makes.map(v=><option key={v} value={v}/>)}</datalist></label>
        <label className="stack"><b>Модель</b><input className="field" list="techbase-code-models" maxLength={120} value={model} onChange={e=>changeModel(e.target.value)}/><datalist id="techbase-code-models">{options.models.map(v=><option key={v} value={v}/>)}</datalist></label>
        <label className="stack"><b>Год выпуска</b><input className="field" inputMode="numeric" maxLength={5} value={year} aria-invalid={!validYear} onChange={e=>update({...current,year:e.target.value})}/></label></>}
        <label className="stack"><b>Поколение (если известно)</b><input className="field" maxLength={120} value={generation} onChange={e=>setExtra({key:contextKey,generation:e.target.value,variant})}/></label>
        <label className="stack"><b>Вариант ЭБУ (если известен)</b><input className="field" maxLength={120} value={variant} onChange={e=>setExtra({key:contextKey,generation,variant:e.target.value})}/></label>
        {garageContextLabel&&<p className="note">Выбрано из гаража: {garageContextLabel}. Если изменить параметры машины, поиск станет ручным.</p>}
        {scopeNotice&&<p className="note" role="status">{scopeNotice}</p>}
        <p className="note">{fixedOrderVehicle?'Марка, модель и год зафиксированы по заявке. Если поколение или ЭБУ неизвестны, найденные записи остаются вариантами для сверки.':'При изменении года введённые поколение и вариант ЭБУ сохраняются; проверьте, относятся ли они к новому году. При указании года или варианта ищем только записи с подтверждённой связью. Без уточнений это список кандидатов, а не подтверждение совместимости.'}</p>
      </div>}
      {hint&&<p className="note" role="status">{hint}</p>}
      {!fixedOrderVehicle&&filterVehicle&&hasCode&&(!make.trim()||!model.trim()||!validYear)&&<button type="button" className="btn ghost small" onClick={()=>setFilterVehicle(false)}>Искать этот код без модели</button>}
      <button type="submit" className="btn techbase-search-submit" disabled={!valid} aria-disabled={loading&&!dirty||undefined}
        onClick={e=>{submitByPointer.current=e.detail>0;}}>{submitLabel}</button>
    </form>
    {dirty&&<p role="status" className="note">Условия изменены. {valid?'Нажмите «'+submitLabel+'», чтобы обновить результаты.':'Исправьте ввод, чтобы обновить результаты.'}</p>}
    <p className={loading&&!dirty&&!pageCarry?undefined:'techbase-code-announcement'} role="status" aria-atomic="true">{!dirty&&!pageCarry&&(loading?'Ищем в ТехБазе…':data?pageOutOfRange?'Результаты изменились, откройте первую страницу.':'Поиск завершён, результатов: '+data.total+'.':'')}</p>
    {error&&!dirty&&<div role="alert" className="banner warn">{error}<button type="button" ref={retryFocus} className="btn ghost small" onClick={retry}>Повторить поиск</button>
      {recovery&&<button type="button" className="btn ghost small" onClick={recoverConfirmedPage}>{recovery.group===search?.group?'Перечитать предыдущую страницу '+recovery.page:'Перечитать страницу '+recovery.page+' с прежним фильтром'}</button>}
      {transientReadFailed&&!loading&&search?.group&&<button type="button" className="btn ghost small" onClick={()=>selectGroup('')}>Снять фильтр блока</button>}
      {recovery&&<p className="note">Предыдущая страница не показана. Кнопка заново запросит её с фильтром блока, который был у этой страницы.</p>}
    </div>}
      {groupData&&(groupData.groups.length>0||!!search?.group)&&<label className="stack"><b>Система / электронный блок</b>
        <select ref={groupFocus} aria-busy={loading} className="field" value={search?.group||''} onChange={e=>selectGroup(e.target.value)}>
          <option value="">Все коды ({groupData.unfilteredTotal})</option>
          {groupData.groups.map(g=><option key={g.id} value={g.id}>{g.system||'Система не подтверждена'} · {g.make} · {g.ecu||'Общий код'}{g.variant?' / '+g.variant:''} · {g.protocol} ({g.count})</option>)}
          {!!search?.group&&!groupData.groups.some(g=>g.id===search.group)&&<option value={search.group}>Группа больше недоступна</option>}
        </select>
        <span className="note">{(loading||error)&&'Показаны варианты последнего успешного чтения. '}Одна ошибка может относиться к нескольким системам. Сумма групп не равна количеству уникальных кодов.</span>
      </label>}
    {data&&!dirty&&<div className="stack">
      <div className="between"><h3 className="techbase-code-results" ref={resultFocus} tabIndex={-1}>Найдено: {data.total}</h3><span className="note">Страница {data.page}</span></div>
      <p className="note">{filterVehicle?'Кандидаты по выбранной модели; проверяйте поколение, год и маркировку ЭБУ.':'Общий поиск по коду: применимость к вашей машине не подтверждена.'}</p>
      {pageOutOfRange?<div className="banner warn stack" role="status">Эта страница больше недоступна: выдача изменилась.
        <button type="button" className="btn ghost small" onClick={()=>page(1)}>Вернуться на первую страницу</button>
      </div>:!data.records.length&&<p>Опубликованных расшифровок для этого запроса пока нет. Это не означает отсутствие неисправности.</p>}
      {data.records.map(r=>{
        const title=readerText(r.title_ru)||readerText(r.title_en)||'Описание не добавлено';
        const detail=readerText(r.detail_ru)||readerText(r.detail_en);
        const links=new Map<string,string>();
        for(const ref of Array.isArray(r.relatedMaterials)?r.relatedMaterials:[]){
          if(!ref||typeof ref.label!=='string'||ref.label.length>250)continue;
          const href=techMaterialPath(audience,ref.id,ref.version),label=readerText(ref.label);
          if(href&&label&&!links.has(href))links.set(href,label);
        }
        return <article key={r.id} className="card stack techbase-document">
        <h3>{r.code} — {title}</h3>
        <span className="note">{r.protocol} · {r.make} · {r.ecu||'Общий код'}</span>
        {detail?<div className="stack"><b>Описание и проверки</b><TechBaseRepairDetail detail={detail}/></div>:<p className="note">Для этого кода пока нет проверенных шагов диагностики.</p>}
        {r.applicability.length>0?<details><summary>Применимость по источнику ({r.applicability.length})</summary>
          {r.applicability.map(a=><p key={a.id}>{dtcAssociationPrefix(filterVehicle,associationMatches(a),a.system_name,!!search?.group,selectedSystem)}{a.vehicle_make} {a.vehicle_model} · {a.system_name}{a.generation?' · '+a.generation:''}{a.component_variant?' · ЭБУ '+a.component_variant:''}{a.year_from!==null||a.year_to!==null?' · '+(a.year_from??'?')+'–'+(a.year_to??'?'):''}</p>)}
        </details>:<p className="note">Привязка к конкретной модели не подтверждена.</p>}
        {links.size>0?<section className="stack" aria-label="Связанные узлы и схемы ТехБазы">
          <b>Связанные узлы и схемы</b>
          {[...links].map(([href,label])=><a key={href} className="btn ghost small" href={href} aria-label={'Связанная схема: '+label}>{label}</a>)}
        </section>:<p className="note">Связанные узлы и схемы пока не добавлены.</p>}
        {(()=>{const enabled=discussionForCard(r.discussion,{audience,recordId:r.id,revision:r.revision,code:r.code,associationIds:r.applicability.map(a=>a.id)});return enabled?
          <Discussion key={JSON.stringify(enabled.scope)} offer={enabled}/> : null;})()}
      </article>;
      })}
    </div>}
    {pagination&&<nav aria-label="Страницы кодов неисправностей" className="techbase-code-pagination">
      <button type="button" className="btn ghost small" disabled={pagination.page<=1&&!pageCarry} aria-disabled={!!pageCarry||undefined}
        onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={e=>page(pagination.page-1,e)}>Назад</button>
      <button type="button" className="btn ghost small" disabled={!pagination.hasMore&&!pageCarry} aria-disabled={!!pageCarry||undefined}
        onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={e=>page(pagination.page+1,e)}>Далее</button>
      <button type="button" className="btn ghost small" onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={focusQuery}>К условиям поиска</button>
      {pageCarry&&<p className="note" role="status">Загружаем страницу {pageCarry.target}…</p>}
    </nav>}
  </section>;
}
