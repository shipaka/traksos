import { useEffect, useMemo, useRef, useState } from 'react';
import { get,getSessionEpoch } from '../api.ts';
import { techStorageKey,readTechDraft,saveTechDraft,clearTechDrafts,validTechPage,actrosFamilyHint,techDocTypeMatches,boundaryYear,type TechPageDraft } from './techBaseSessionQa20261210.ts';
import { useMe } from '../ui.tsx';
import { TechBaseDtc } from './techBaseDtc.tsx';
import {catalogYearGroup,type TechScope} from './techBaseSearchPresentation20261209.ts';

type Audience = 'driver' | 'master';
type TechDoc = {
  id:string; title:string; audience:Audience; kind:'truck'|'trailer'|'component';
  vehicleMake:string|null; models:string[]; modelYearFrom?:number; modelYearTo?:number; componentMake:string|null;
  system:string; type:string; language:string; source:string; url:string;
  access:'open'|'portal'; applicability:'brand'|'model'|'component'|'vin';
  warning:string; reviewedOn:string;
};
type Payload = { audiences: Audience[]; documents: TechDoc[] };
type GarageVehicle = { id:string; brand:string; model?:string|null; year?:number|null; plate?:string|null };
const KIND_LABELS = { all:'Все типы', truck:'Грузовики', trailer:'Прицепы', component:'Узлы и агрегаты' };
const TYPE_LABELS: Record<string,string> = { operation:'Эксплуатация',maintenance:'ТО',diagnostics:'Диагностика',wiring:'Схемы',parts:'Запчасти',service:'Ремонт' };
const normalize = (s:string) => s.toLowerCase().replace(/[^a-zа-яё0-9]+/gi,'');
const MAKE_ALIASES:Record<string,string> = {
  скания:'scania',сканиа:'scania',вольво:'volvo',мерседес:'mercedesbenz',
  мерседесбенц:'mercedesbenz',даф:'daf',ман:'man',рено:'renault',
  ивеко:'iveco',камаз:'kamaz',маз:'maz',
};
const makeKey=(s:string)=>MAKE_ALIASES[normalize(s)]||normalize(s);
function sourceAction(d:TechDoc) {
  if(/копи/i.test(d.source))return 'Открыть стороннюю копию';
  if(/вторич/i.test(d.source))return 'Открыть сторонний справочник';
  if(d.access==='portal')return 'Открыть портал (возможен вход)';
  return 'Открыть источник';
}
window.addEventListener('traksos-auth-session-change',clearTechDrafts);
const yearValue=(s:string)=>/^\d{4}$/.test(s)&&Number(s)>=1900&&Number(s)<=2100?Number(s):null;

export function TechBase({ audience, initialVehicleId = '' }: { audience:Audience; initialVehicleId?:string }) {
  const {me}=useMe();
  if(!me)return <p role="status">Проверяем доступ к ТехБазе…</p>;
  return <TechBaseSession key={JSON.stringify([me.id,getSessionEpoch(),audience,initialVehicleId])} audience={audience} initialVehicleId={initialVehicleId} owner={me.id}/>;
}
function TechBaseSession({audience,initialVehicleId,owner}:{audience:Audience;initialVehicleId:string;owner:string}){
  const { me } = useMe();
  const storageKey=techStorageKey(owner,audience,initialVehicleId,'page');
  const epoch=useRef(getSessionEpoch()).current;
  const [restored]=useState(()=>readTechDraft(storageKey,validTechPage));
  const isMaster = audience === 'master';
  const [payload,setPayload] = useState<Payload|null>(null);
  const [vehicles,setVehicles] = useState<GarageVehicle[]>([]);
  const [vehicleId,setVehicleId] = useState(restored?.vehicleId??initialVehicleId);
  const [kind,setKind] = useState<'all'|'truck'|'trailer'|'component'>(restored?.kind??(initialVehicleId?'truck':'all'));
  const [make,setMake] = useState(restored?.make??'');
  const [model,setModel] = useState(restored?.model??'');
  const [year,setYear] = useState(restored?.year??'');
  const [view,setView] = useState<'materials'|'codes'>(restored?.view??'materials');
  const [garageConfirmed,setGarageConfirmed]=useState(isMaster);
  const [returnVehicle,setReturnVehicle]=useState(initialVehicleId||restored?.vehicleId||'');
  const [modelFocus,setModelFocus] = useState(0);
  const [system,setSystem] = useState(restored?.system??'');
  const [documentType,setDocumentType] = useState(restored?.documentType??'');
  const [query,setQuery] = useState(restored?.query??'');
  const [error,setError] = useState('');
  const [vehicleError,setVehicleError] = useState('');
  const [catalogRetry,setCatalogRetry] = useState(0);
  const [vehiclesRetry,setVehiclesRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setPayload(null); setError('');
    get('/api/techbase?audience='+audience)
      .then((data:Payload) => { if(active) {
        // An HTTP 200 with a malformed response must not look like an empty,
        // verified manufacturer catalog.
        if(!data || !Array.isArray(data.documents) || !Array.isArray(data.audiences))
          throw new Error('invalid_techbase');
        if(!data.audiences.includes(audience)){setError('Этот раздел ТехБазы недоступен для текущей роли.');return;}
        setPayload(data);
      }})
      .catch(() => { if(active) setError('Не удалось получить каталог. Проверьте подключение и права доступа.'); });
    return () => { active = false; };
  }, [audience, me?.id, catalogRetry]);
  useEffect(()=>{
    const draft:TechPageDraft={view,vehicleId,kind,make,model,year,system,documentType,query};
    if(getSessionEpoch()===epoch)saveTechDraft(storageKey,draft);
  },[storageKey,view,vehicleId,kind,make,model,year,system,documentType,query]);
  useEffect(() => {
    if (isMaster) return;
    let active = true;
    setVehicleError('');setGarageConfirmed(false);
    get('/api/vehicles').then((data:GarageVehicle[]) => {
      if (active) {
        if(!Array.isArray(data))throw new Error('invalid_garage');
        setVehicles(data);setGarageConfirmed(true);
        setVehicleId(id=>id&&!data.some(v=>v.id===id)?'':id);
      }
    }).catch(() => {
      if(active) {
        setVehicles([]);
        setVehicleError('Не удалось загрузить машины из гаража. Можно искать вручную или повторить загрузку.');
      }
    });
    return () => {active=false;};
  }, [isMaster, me?.id, vehiclesRetry]);
  const chosen = vehicles.find(v => v.id === vehicleId);
  const selectedMake = (chosen?.brand || make).trim();
  const selectedModel = (chosen?.model || (chosen?'':model)).trim();
  const selectedYear = chosen ? chosen.year||null : yearValue(year);
  const makes = [...new Set((payload?.documents??[]).filter(d=>kind==='all'||d.kind===kind)
    .map(d=>d.vehicleMake||d.componentMake||'').filter(Boolean))].sort();
  const canonicalMake = makes.find(m=>makeKey(m)===makeKey(selectedMake))||selectedMake;
  const models = [...new Set((payload?.documents??[]).filter(d=>
    (kind==='all'||kind===d.kind)&&(!selectedMake||makeKey(d.vehicleMake||d.componentMake||'')===makeKey(selectedMake)))
    .flatMap(d=>d.models))].sort();
  useEffect(()=>{
    if(!modelFocus)return;
    const field=document.getElementById('techbase-model-context') as HTMLInputElement|null;
    if(field?.disabled)document.getElementById('techbase-garage-context')?.focus();
    else field?.focus();
  },[modelFocus]);
  const matchingScope = useMemo(() => (payload?.documents ?? []).filter(d => {
    if (kind !== 'all' && d.kind !== kind) return false;
    if (!techDocTypeMatches(d.id,d.type,documentType)) return false;
    // Never treat a component reference as validated for the selected truck.
    if (selectedMake && d.kind === 'component' && kind !== 'component') return false;
    if (selectedMake && makeKey(d.vehicleMake||d.componentMake||'') !== makeKey(selectedMake)) return false;
    if (selectedModel && d.models.length && !d.models.some(m=>normalize(m)===normalize(selectedModel))) return false;
    if (selectedYear && d.modelYearFrom && selectedYear < d.modelYearFrom) return false;
    if (selectedYear && d.modelYearTo && selectedYear > d.modelYearTo) return false;
    if (query) {
      const words = (d.title+' '+d.system+' '+d.source+' '+d.models.join(' ')+' '+(d.componentMake||'')).toLowerCase();
      if (!words.includes(query.trim().toLowerCase())) return false;
    }
    return true;
  }),[payload,kind,documentType,query,selectedMake,selectedModel,selectedYear]);
  const systems = [...new Set(matchingScope.map(d=>d.system))].sort();
  const docs=matchingScope.filter(d=>!system||d.system===system);
  const knownDocs=docs.filter(d=>!boundaryYear(d.id,selectedYear)&&catalogYearGroup(selectedYear,d.modelYearFrom,d.modelYearTo)==='confirmed');
  const unknownDocs=docs.filter(d=>boundaryYear(d.id,selectedYear)||catalogYearGroup(selectedYear,d.modelYearFrom,d.modelYearTo)==='unknown');
  const groups = [...new Set(knownDocs.map(d=>d.system))].sort().map(name => ({name,entries:knownDocs.filter(d=>d.system===name)}));
  if(unknownDocs.length)groups.push({name:'Год применимости не подтверждён',entries:unknownDocs});
  const clearVehicle=()=>{setVehicleId('');setMake('');setModel('');setYear('');setSystem('');};
  const resetFilters=()=>{clearVehicle();setKind('all');setDocumentType('');setQuery('');};
  const openComponents=()=>{if(chosen)setReturnVehicle(chosen.id);clearVehicle();setKind('component');setDocumentType('');setQuery('');};
  const returnTo=vehicles.find(v=>v.id===returnVehicle);
  const [familyBrowse,setFamilyBrowse]=useState(false);
  useEffect(()=>setFamilyBrowse(false),[selectedMake,selectedModel,selectedYear]);
  const familyCandidate=!isMaster&&!docs.length&&actrosFamilyHint(makeKey(selectedMake),selectedModel)?payload?.documents.find(d=>d.id==='mercedes-driver'):undefined;
  const dtcKind=kind==='component'?'component':kind==='trailer'?'trailer':'truck';
  const canSeeMaster = !!payload?.audiences.includes('master');
  const updateCodeScope=(scope:TechScope)=>{setVehicleId('');setKind(scope.kind);setMake(scope.make);setModel(scope.model);setYear(scope.year);setSystem('');};
  const codeOptions=(nextKind:TechScope['kind'],nextMake:string)=>{
    const matching=(payload?.documents??[]).filter(d=>d.kind===nextKind);
    return {makes:[...new Set(matching.map(d=>d.vehicleMake||d.componentMake||'').filter(Boolean))].sort(),models:[...new Set(matching.filter(d=>!nextMake||makeKey(d.vehicleMake||d.componentMake||'')===makeKey(nextMake)).flatMap(d=>d.models))].sort()};
  };

  return <main className="techbase-page">
    <section className="techbase-hero">
      <div className="techbase-eyebrow">TrakSOS / ТехБаза / {isMaster?'Профессиональная':'Для водителя'}</div>
      <h1>{isMaster?'ТехБаза мастера':'ТехБаза водителя'}</h1>
      <p>{isMaster?'Схемы, диагностика, ремонт и документация производителя — с проверкой применимости.':'Эксплуатация, безопасные проверки, инструкции и обслуживание вашего транспорта.'}</p>
      <div className="techbase-hero-actions">
        {canSeeMaster && <><a href="#/techbase/driver" className={!isMaster?'selected':''}>Для водителя</a><a href="#/techbase/master" className={isMaster?'selected':''}>Для мастера</a></>}
      </div>
    </section>
    <nav className="techbase-section-nav" aria-label="Разделы ТехБазы">
      <button type="button" className="btn ghost" aria-pressed={view==='materials'} onClick={()=>setView('materials')}>Материалы</button>
      <button type="button" className="btn ghost" aria-pressed={view==='codes'} onClick={()=>setView('codes')}>Коды</button>
      <button type="button" className="btn ghost" onClick={()=>{setView('materials');setModelFocus(n=>n+1);}}>По модели</button>
    </nav>
    <div hidden={view!=='materials'}>
    <section className="card stack techbase-filter" aria-label="Поиск технических материалов">
      {!isMaster && vehicleError && <div className="banner warn" role="alert">
        {vehicleError}
        <button type="button" className="btn ghost small" onClick={()=>setVehiclesRetry(n=>n+1)}>
          Повторить загрузку гаража
        </button>
      </div>}
      {!isMaster && vehicles.length>0 && <label className="stack">
        <b>Машина из моего гаража</b>
        <select id="techbase-garage-context" className="field" value={vehicleId} onChange={e=>{clearVehicle();setVehicleId(e.target.value);setKind(e.target.value?'truck':'all');}}>
          <option value="">Все машины / ручной поиск</option>
          {vehicles.map(v=><option key={v.id} value={v.id}>{v.brand} {v.model||''} {v.year||''} {v.plate?'· '+v.plate:''}</option>)}
        </select>
      </label>}
      <div className="grid2">
        <label className="stack"><b>Раздел техники</b>
          <select className="field" value={kind} onChange={e=>{const next=e.target.value as typeof kind;setKind(next);setSystem('');if(next!==kind&&next!=='all'&&(kind!=='all'||next==='component'||!!selectedMake&&next==='trailer'||chosen&&next!=='truck'))clearVehicle();}}>
            {Object.entries(KIND_LABELS).map(([v,n])=><option key={v} value={v}>{n}</option>)}
          </select>
        </label>
        <label className="stack"><b>Система</b>
          <select className="field" value={system} onChange={e=>setSystem(e.target.value)}>
            <option value="">Все системы</option>
            {system&&!systems.includes(system)&&<option value={system}>{system} — нет в текущем выборе</option>}
            {systems.map(s=><option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="stack"><b>Тип материала</b>
          <select className="field" value={documentType} onChange={e=>setDocumentType(e.target.value)}>
            <option value="">Любой тип документа</option>
            {Object.entries(TYPE_LABELS).map(([v,n])=><option key={v} value={v}>{n}</option>)}
          </select>
        </label>
        <label className="stack"><b>{kind==='component'?'Производитель агрегата':'Марка техники'}</b>
          <input id="techbase-model-context" className="field" list="techbase-makes" value={selectedMake} disabled={!!chosen}
            placeholder="Например, Scania или Скания" onChange={e=>{setMake(e.target.value);setModel('');setYear('');setSystem('');}} />
          <datalist id="techbase-makes">{makes.map(m=><option key={m} value={m}/>)}</datalist>
        </label>
        <label className="stack"><b>Модель</b>
          <input className="field" list="techbase-models" value={selectedModel} disabled={!!chosen}
            placeholder="Модель или поколение" onChange={e=>{setModel(e.target.value);setSystem('');}} />
          <datalist id="techbase-models">{models.map(m=><option key={m} value={m}/>)}</datalist>
        </label>
        <label className="stack"><b>Год выпуска</b>
          <input className="field" inputMode="numeric" maxLength={4} value={chosen?String(chosen.year||''):year} disabled={!!chosen}
            aria-invalid={!chosen&&!!year&&!selectedYear} placeholder="Например, 2023" onChange={e=>{setYear(e.target.value);setSystem('');}} />
        </label>
        <label className="stack"><b>Название, модель или система</b>
          <input className="field" value={query} placeholder="EBS, BPW, Vector, руководство..." onChange={e=>setQuery(e.target.value)} />
        </label>
      </div>
      {!chosen&&year&&!selectedYear&&<p className="note" role="status">Введите четырёхзначный год от 1900 до 2100; пока год не применён.</p>}
      <div className="row" style={{flexWrap:'wrap',gap:8}}>
        <button type="button" className="btn ghost small" onClick={resetFilters}>Сбросить фильтры</button>
        {selectedMake&&kind!=='component'&&<button type="button" className="btn ghost small" onClick={openComponents}>Отдельные агрегаты</button>}
        {selectedMake&&<button type="button" className="btn ghost small" onClick={()=>setView('codes')}>Коды для выбранной техники</button>}
      </div>
      {kind==='component'&&<><p className="note">Это самостоятельный справочник агрегатов. Проверяйте маркировку установленного блока; совместимость с машиной не установлена.</p>{garageConfirmed&&returnTo&&<button className="btn ghost small" onClick={()=>{resetFilters();setVehicleId(returnTo.id);setKind('truck');}}>Вернуться к {returnTo.brand} {returnTo.model||''}</button>}</>}
      {chosen && <div className="techbase-context">Выбрано из гаража: {chosen.brand} {chosen.model||''} {chosen.year||''}.
        Документы по отдельным агрегатам требуют проверки маркировки блока — привязка к машине не доказывает их совместимость.</div>}
      {isMaster && <div className="techbase-context">Для электросхем и распиновок дополнительно проверьте номер блока, ревизию, двигатель и комплектацию. Без этого материалы являются справочными.</div>}
    </section>
    {error && <div className="banner warn" role="alert">{error}
      <button type="button" className="btn ghost small" onClick={()=>setCatalogRetry(n=>n+1)}>
        Повторить загрузку каталога
      </button>
    </div>}
    {!payload && !error && <div className="card" role="status">Загружаем каталог производителя…</div>}
    {payload && <div className="stack">
      <div className="between"><h2>Материалы</h2><span className="pill">{docs.length} найдено</span></div>
      {selectedYear&&unknownDocs.length>0&&<p className="note">По указанному году: {knownDocs.length} с указанным диапазоном · {unknownDocs.length} с неполным или неизвестным диапазоном. Применимость последних нужно проверить отдельно.</p>}
      {docs.length===0 && <div className="card stack">
        <p>Для выбранных условий пока нет подтверждённых материалов. Мы не показываем схемы другой машины как подходящие.</p>
        {familyCandidate&&<><button className="btn ghost small" onClick={()=>setFamilyBrowse(v=>!v)}>{familyBrowse?'Скрыть материалы линейки':'Посмотреть материалы линейки Actros'}</button>{familyBrowse&&<div className="card stack"><b>{familyCandidate.title}</b><p className="note">Общий каталог линейки, не подтверждение применимости к {selectedModel}. {familyCandidate.warning}</p><a className="btn ghost small" href={familyCandidate.url} target="_blank" rel="noopener noreferrer">Открыть источник</a></div>}</>}
        {system&&<button type="button" className="btn ghost small" onClick={()=>setSystem('')}>Снять фильтр системы</button>}
        <button type="button" className="btn ghost small" onClick={resetFilters}>Сбросить все фильтры</button>
        {selectedMake&&kind!=='component'&&<button type="button" className="btn ghost small" onClick={openComponents}>Перейти к отдельным агрегатам</button>}
      </div>}
      {isMaster&&makeKey(selectedMake)==='volvo'&&!docs.length&&<p className="note">В профессиональном разделе нет материалов Volvo по этим условиям. Для эксплуатации {payload.audiences.includes('driver')?<a href="#/techbase/driver">откройте раздел водителя</a>:'воспользуйтесь доступным руководством водителя'}; ремонтную применимость проверяйте отдельно.</p>}
      {groups.map(group => <details className="techbase-system" key={group.name} open={groups.length===1||undefined}>
        <summary className="techbase-system-title">{group.name} <span className="note">({group.entries.length})</span></summary>
        <div className="techbase-grid">
        {group.entries.map(d=><article className="card stack techbase-document" key={d.id}>
        <div className="between"><span className="pill">{TYPE_LABELS[d.type]||d.type}{d.id==='zf-ebs31'?' / Ремонт':''}</span><span className="note">{d.language} · {d.access==='portal'?'Портал':'Открытый источник'}</span></div>
        <h3>{d.title}</h3>
        <span className="note">{d.vehicleMake||d.componentMake||'Компонент'}{d.models.length?' / '+d.models.join(', '):''} · {d.system}</span>
        <span className="note">{d.modelYearFrom||d.modelYearTo?'Годы: '+(d.modelYearFrom??'не указан')+' — '+(d.modelYearTo??'не указан'):'Точный год источником не подтверждён'} · {d.kind==='component'?'Проверьте маркировку агрегата':'Справочный материал'}</span>
        <p className="techbase-warning">{d.warning}</p>
        <div className="between"><span className="note">{d.source}</span><a className="btn ghost small" href={d.url} target="_blank" rel="noopener noreferrer">{sourceAction(d)} ↗</a></div>
      </article>)}
        </div>
      </details>)}
    </div>}
    </div>
    <div hidden={view!=='codes'}>
      {payload?.audiences.includes(audience)&&(!vehicleId||garageConfirmed||isMaster) ? <TechBaseDtc key={JSON.stringify([me?.id,audience,initialVehicleId])} storageKey={techStorageKey(owner,audience,initialVehicleId,'dtc')}
        audience={audience} initialMake={canonicalMake} initialModel={selectedModel} initialYear={selectedYear} initialKind={dtcKind}
        scope={{kind:dtcKind,make:selectedMake,model:selectedModel,year:chosen?String(chosen.year||''):year}} onScopeChange={updateCodeScope} optionsFor={codeOptions} canonicalMake={m=>codeOptions(dtcKind,m).makes.find(x=>makeKey(x)===makeKey(m))||m} /> :
        vehicleId&&vehicleError?<div role="alert" className="banner warn">{vehicleError}<button type="button" className="btn ghost small" onClick={()=>setVehiclesRetry(n=>n+1)}>Повторить гараж</button><button type="button" className="btn ghost small" onClick={clearVehicle}>Ручной поиск без гаража</button></div>:error?<div role="alert" className="banner warn">{error}<button type="button" className="btn ghost small" onClick={()=>setCatalogRetry(n=>n+1)}>Повторить загрузку каталога</button></div>:<p role="status">Проверяем доступ к ТехБазе…</p>}
    </div>
    <div className="techbase-footer-note">В этом разделе пока представлены справочные материалы и ссылки на источники, в том числе сторонние. TrakSOS не хранит копии без разрешения и не подтверждает применимость автоматически. Инструкции по критически важным тормозным и электрическим системам предназначены для квалифицированных специалистов.</div>
  </main>;
}
