import {filterFolderCodes,type FolderCodeEntry} from './techFolderCodeFilter.ts';
import {folderSelection} from './techFolderCounts.ts';
import {useEffect,useId,useLayoutEffect,useRef,useState,type MouseEvent} from 'react';
import {get} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {TechMaterialVersion,techMaterialPath,type TechMaterialSection} from './techMaterialVersion.tsx';

type Audience='driver'|'master';
type Entry=FolderCodeEntry&{title:string};
type Item={id:string;label:string};
// Only the validated r1 wire contract is visible to the client.
type FolderBrand=Item&{kind:'truck'|'trailer';series:Item[]};
type FolderSystem=Item&{blocks:(Item&{subtypes:Item[]})[]};
type FolderBlockLabel={brand:string;series:string;system:string;block:string;label:string};
type Placement=Omit<FolderBlockLabel,'label'>&{
 subtype:string;channel:string;yearFrom?:number;yearTo?:number;ref:{id:string;version:string};
};
type Payload={
 revision:'r1';audience:Audience;brands:FolderBrand[];systems:FolderSystem[];
 channels:Item[];knownBlockLabels:FolderBlockLabel[];placements:Placement[];
};
type Vehicle={kind:'truck'|'trailer';make:string;model:string;year:string};

const id=/^[a-z0-9][a-z0-9-]{0,95}$/;
const list=(v:unknown,limit:number):unknown[]=>{
 if(!Array.isArray(v)||v.length>limit)throw Error('Неверная структура каталога.');
 return v;
};
const object=(v:unknown):Record<string,unknown>=>{
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Неверная структура каталога.');
 return v as Record<string,unknown>;
};
const safeId=(v:unknown):string=>{
 if(typeof v!=='string'||!id.test(v))throw Error('Неверная структура каталога.');
 return v;
};
function named(v:unknown){const x=object(v);const key=safeId(x.id);
 if(typeof x.label!=='string'||!x.label.trim()||x.label.length>100)throw Error('Неверная структура каталога.');
 return {x,id:key,label:x.label};}
export function readTechBaseFolderDirectory(raw:unknown,audience:Audience):Payload{
 const x=object(raw);
 if(x.revision!=='r1'||x.audience!==audience)throw Error('Неверная версия или раздел каталога.');
 const brands=list(x.brands,50).map((v):FolderBrand=>{
  const n=named(v);const kind=n.x.kind;
  if(kind!=='truck'&&kind!=='trailer')throw Error('Неверный тип техники.');
  return {id:n.id,label:n.label,kind,series:list(n.x.series,100).map(w=>{const el=named(w);return {id:el.id,label:el.label}})};
 });
 const systems=list(x.systems,30).map(v=>{
  const n=named(v);
  return {id:n.id,label:n.label,blocks:list(n.x.blocks,30).map(w=>{
   const el=named(w);return {id:el.id,label:el.label,subtypes:list(el.x.subtypes,20).map(v=>{
    const t=named(v);return {id:t.id,label:t.label};
   })};
  })};
 });
 const channels=list(x.channels,12).map(v=>{const n=named(v);return {id:n.id,label:n.label};});
 const unique=(values:Item[])=>new Set(values.map(v=>v.id)).size===values.length;
 if(!unique(brands)||brands.some(b=>!unique(b.series))||!unique(systems)||systems.some(s=>!unique(s.blocks)||s.blocks.some(b=>!unique(b.subtypes)))||!unique(channels))
  throw Error('В каталоге повторяются разделы.');
 const placements=list(x.placements,15000).map(v=>{
  const p=object(v),ref=object(p.ref);
  const brand=safeId(p.brand),series=safeId(p.series),system=safeId(p.system),block=safeId(p.block),subtype=safeId(p.subtype),channel=safeId(p.channel);
  const year=(v:unknown)=>{if(v===undefined)return undefined;
   if(typeof v!=='number'||!Number.isInteger(v)||v<1900||v>2100)throw Error('Неверный год применимости.');
   return v;};
  const yearFrom=year(p.yearFrom),yearTo=year(p.yearTo);
  if(!brands.some(b=>b.id===brand&&b.series.some(s=>s.id===series))||
    !systems.some(s=>s.id===system&&s.blocks.some(b=>b.id===block&&b.subtypes.some(t=>t.id===subtype)))||
    !channels.some(c=>c.id===channel)||(yearFrom!==undefined&&yearTo!==undefined&&yearFrom>yearTo)||
    typeof ref.version!=='string'||!techMaterialPath(audience,safeId(ref.id),ref.version))throw Error('Карточка указывает на неизвестный раздел.');
  return {brand,series,system,block,subtype,channel,yearFrom,yearTo,ref:{id:safeId(ref.id),version:ref.version}};
 });
 const knownBlockLabels=list(x.knownBlockLabels,200).map(v=>{
  const n=object(v),brand=safeId(n.brand),series=safeId(n.series),system=safeId(n.system),block=safeId(n.block);
  if(!brands.some(b=>b.id===brand&&b.series.some(s=>s.id===series))||
    !systems.some(s=>s.id===system&&s.blocks.some(b=>b.id===block))||
    typeof n.label!=='string'||!n.label.trim()||n.label.length>100)throw Error('Неверное обозначение блока.');
  return {brand,series,system,block,label:n.label};
 });
 return {revision:'r1',audience,brands,systems,channels,knownBlockLabels,placements};
}
const stages=['Тип техники','Марка','Серия или модель','Система','Блок','Подтип','Тип материала'];
const collator=new Intl.Collator('ru',{numeric:true});
export type FolderReaderPosition={trail:Item[];page:number;material:Placement['ref'];section:TechMaterialSection;year:string;codeQuery:string;filledOnly:boolean};
type FolderProps={
 audience:Audience;session:string;documents:readonly Entry[];onCodes:(vehicle:Vehicle)=>void;
 materialStatus:'loading'|'error'|'partial'|'ready';materialRetrying:boolean;
 onRetryMaterials:(event:MouseEvent<HTMLButtonElement>)=>void;
 returnPosition?:FolderReaderPosition;onOpenRelated?:(position:FolderReaderPosition)=>void;
};
export function TechBaseFolderTree(props:FolderProps){
 const [active,setActive]=useState(true);
 useEffect(()=>{
  const reset=()=>setActive(false);
  window.addEventListener('traksos-auth-session-change',reset);
  return()=>window.removeEventListener('traksos-auth-session-change',reset);
 },[]);
 return active?<FolderTree key={props.session} {...props}/>:null;
}
function FolderTree({audience,session,documents,onCodes,materialStatus,materialRetrying,onRetryMaterials,returnPosition,onOpenRelated}:FolderProps){
 const tree=usePrivateRead(async()=>readTechBaseFolderDirectory(await get('/api/techbase/structure?audience='+audience),audience),'tech-folders:'+session+':'+audience);
 const [trail,setTrail]=useState<Item[]>(returnPosition?.trail??[]),[selected,setSelected]=useState<Pick<Placement,'ref'>|null>(returnPosition?{ref:returnPosition.material}:null),[year,setYear]=useState(returnPosition?.year??''),[page,setPage]=useState(returnPosition?.page??0);
 const [section,setSection]=useState<TechMaterialSection>(returnPosition?.section??'overview');
 const heading=useRef<HTMLHeadingElement>(null),wantFocus=useRef(false),returnLink=useRef<HTMLButtonElement>(null),returnTo=useRef<string|null>(returnPosition?returnPosition.material.id+'/'+returnPosition.material.version:null);
 const retrySource=useRef<HTMLButtonElement|null>(null);
 const [structureRetrying,setStructureRetrying]=useState(false);
 const structureRetrySource=useRef<HTMLButtonElement|null>(null);
 useLayoutEffect(()=>{
  const source=structureRetrySource.current;
  if(tree.loading||!source)return;
  structureRetrySource.current=null;
  if(tree.data&&(document.activeElement===source||(!source.isConnected&&document.activeElement===document.body))){
   heading.current?.focus({preventScroll:true});
  }
 },[tree.loading,tree.data]);
 const yearInput=useRef<HTMLInputElement>(null),yearErrorId=useId();
 const yearResetSource=useRef<HTMLButtonElement|null>(null);
 useLayoutEffect(()=>{
  const source=yearResetSource.current;
  if(!source)return;
  yearResetSource.current=null;
  if(document.activeElement===source||(!source.isConnected&&document.activeElement===document.body)){
   yearInput.current?.focus();
  }
 },[year]);
 useLayoutEffect(()=>{
  if(materialStatus!=='ready'||!retrySource.current)return;
  const source=retrySource.current;
  retrySource.current=null;
  if(document.activeElement===source||(!source.isConnected&&document.activeElement===document.body)){
   heading.current?.focus({preventScroll:true});
  }
 },[materialStatus]);
 const data=tree.data,picked=trail.map(x=>x.id);
 const [kind,brandId,seriesId,systemId,blockId,subtypeId,channelId]=picked;
 const brand=data?.brands.find(x=>x.id===brandId&&x.kind===kind);
 const model=brand?.series.find(x=>x.id===seriesId);
 const system=data?.systems.find(x=>x.id===systemId);
 const block=system?.blocks.find(x=>x.id===blockId);
 const [codeQuery,setCodeQuery]=useState(returnPosition?.codeQuery??'');
 const codeInput=useRef<HTMLInputElement>(null),codeResetSource=useRef<HTMLButtonElement|null>(null);
 useLayoutEffect(()=>{
  const source=codeResetSource.current;
  if(!source)return;
  codeResetSource.current=null;
  if(document.activeElement===source||(!source.isConnected&&document.activeElement===document.body)){
   (codeInput.current??heading.current)?.focus();
  }
 },[codeQuery]);
 const [filledOnly,setFilledOnly]=useState(returnPosition?.filledOnly??false);
 const options=(trail.length===0?[{id:'truck',label:'Грузовики'},{id:'trailer',label:'Прицепы'}]:
  trail.length===1?data?.brands.filter(x=>x.kind===kind):
  trail.length===2?brand?.series:trail.length===3?data?.systems:
  trail.length===4?system?.blocks.map(b=>({id:b.id,label:data?.knownBlockLabels.find(x=>x.brand===brandId&&x.series===seriesId&&x.system===systemId&&x.block===b.id)?.label??b.label})):
  trail.length===5?block?.subtypes:trail.length===6?data?.channels:[])??[];
 const numericYear=/^(19\d\d|20\d\d|2100)$/.test(year)?Number(year):null;
 const invalidYear=!!year&&numericYear===null;
 const permitted=new Map((materialStatus==='ready'||materialStatus==='partial'?documents:[]).flatMap(d=>d.illustratedRef?.id===d.id?[[d.id+'/'+d.illustratedRef.version,d.title] as const]:[]));
 const selection=folderSelection(data?.placements??[],new Map(data?.brands.map(b=>[b.id,b.kind] as const)),permitted,picked,numericYear,invalidYear);
 const countsReady=materialStatus==='ready'&&!invalidYear;
 const visibleOptions=countsReady&&filledOnly?options.filter(n=>selection.count(n.id)>0):options;
 const inCodes=channelId==='codes';
 const rows=inCodes?filterFolderCodes(selection.rows,documents,codeQuery):selection.rows;
 rows.sort((a,b)=>collator.compare(a.title,b.title));
 const shown=rows.find(p=>p.ref.id===selected?.ref.id&&p.ref.version===selected?.ref.version);
 const groupPages=Math.max(1,Math.ceil(rows.length/20)),activePage=Math.min(page,groupPages-1);
 function openRelated(e:MouseEvent<HTMLAnchorElement>){
  if(e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!shown)return;
  const href=e.currentTarget.getAttribute('href');
  const exact=href?.match(/^#\/techbase\/(driver|master)\/material\/([a-z0-9][a-z0-9-]{0,95})\/(r[1-9][0-9]{0,5})$/);
  if(exact?.[1]!==audience)return;
  onOpenRelated?.({trail,page:activePage,material:shown.ref,section,year,codeQuery,filledOnly});
 }
 useEffect(()=>{
  if(!wantFocus.current)return;
  wantFocus.current=false;
  (shown?heading.current:returnLink.current??heading.current)?.focus({preventScroll:true});
 },[trail,shown?.ref.id]);
 function move(next:Item[]){
  wantFocus.current=true;returnTo.current=null;retrySource.current=null;setCodeQuery('');setTrail(next);setPage(0);setSelected(null);
  if(next.length<3)setYear('');
 }
 return <section className="card stack techbase-tree" aria-label="Структура каталога техники">
  <nav className="row techbase-tree-path" aria-label="Путь в структуре ТехБазы">
   <button type="button" className="btn ghost small" onClick={()=>move([])}>Структура</button>
   {trail.map((n,i)=><button type="button" className="btn ghost small" key={i} aria-current={i===trail.length-1?'location':undefined} onClick={()=>move(trail.slice(0,i+1))}>{n.label}</button>)}
  </nav>
  <h3 ref={heading} tabIndex={-1}>{shown?'Карточка раздела':stages[trail.length]??'Материалы раздела'}</h3>
  <p className="note">Разделы существуют и без карточек. Название блока не подтверждает, что он установлен на каждой машине.</p>
  {tree.loading&&<p role="status">Загружаем структуру…</p>}
  {tree.error&&<p role="alert">{tree.error}</p>}
  {(tree.error||structureRetrying)&&<button type="button" className="btn ghost small" aria-disabled={structureRetrying}
   onClick={async e=>{
    if(structureRetrying)return;
    structureRetrySource.current=e.detail===0?e.currentTarget:null;
    setStructureRetrying(true);
    try{await tree.reload()}finally{setStructureRetrying(false)}
   }}>{structureRetrying?'Структура загружается…':'Повторить загрузку структуры'}</button>}
  {data&&<>
   {model&&<label className="stack">Год выпуска для проверки применимости<input ref={yearInput} className="field" inputMode="numeric" maxLength={5} value={year}
     aria-invalid={invalidYear||undefined} aria-describedby={invalidYear?yearErrorId:undefined} onChange={e=>{setYear(e.currentTarget.value);setSelected(null);setPage(0)}}/></label>}
   {invalidYear&&<p id={yearErrorId} role="alert">Укажите четырёхзначный год или оставьте поле пустым.</p>}
   {countsReady&&!shown&&<div className="stack">
     <span className="note">Карточек в разделе{numericYear?' за выбранный год':''} · {selection.total}</span>
     {selection.uncertain>0&&<div className="stack">
       <span className="note">Годы выпуска указаны не полностью у {selection.uncertain} карточек. Они скрыты фильтром.</span>
       <button type="button" className="btn ghost small" onClick={e=>{yearResetSource.current=e.detail===0?e.currentTarget:null;setYear('');setPage(0);setSelected(null)}}>Показать без фильтра по году</button>
     </div>}
     {trail.length<7&&<label className="row"><input type="checkbox" checked={filledOnly}
       onChange={e=>setFilledOnly(e.currentTarget.checked)}/> Только разделы с карточками</label>}
     {trail.length<7&&filledOnly&&!visibleOptions.length&&<p className="note">Нет заполненных разделов. Снимите отметку, чтобы увидеть все папки.</p>}
   </div>}
   {trail.length<7&&<div className="row techbase-tree-options">{visibleOptions.map(n=><button type="button" className="btn ghost" key={n.id}
     onClick={()=>move([...trail,{id:n.id,label:n.label}])} aria-label={n.label}
     title={countsReady?n.label+' · карточек: '+selection.count(n.id):n.label}>
     {n.label}{countsReady&&<span className="note" aria-hidden="true"> · {selection.count(n.id)}</span>}</button>)}</div>}
   {trail.length===7&&!shown&&<>
     {materialStatus==='loading'&&<p role="status">Загружаем карточки раздела…</p>}
     {materialStatus==='error'&&<p role="alert">Не удалось загрузить карточки раздела.</p>}
     {materialStatus==='partial'&&<p role="alert">Карточки раздела загружены не полностью.</p>}
     {(materialStatus==='error'||materialStatus==='partial'||materialRetrying)&&
       <button type="button" className="btn ghost small" aria-disabled={materialRetrying}
         onClick={e=>{
           if(materialRetrying)return;
           retrySource.current=e.detail===0?e.currentTarget:null;
           onRetryMaterials(e);
         }}>{materialRetrying?'Карточки загружаются…':'Повторить загрузку карточек'}</button>}
     {inCodes&&(selection.rows.length>0||codeQuery)&&<div className="stack">
       <label className="stack">Код в выбранном блоке<input ref={codeInput} className="field" autoComplete="off" spellCheck={false}
         value={codeQuery} onChange={e=>{setCodeQuery(e.currentTarget.value);setPage(0)}} placeholder="Код или его начало"/></label>
       {codeQuery&&<button type="button" className="btn ghost small" onClick={e=>{codeResetSource.current=e.detail===0?e.currentTarget:null;setCodeQuery('');setPage(0)}}>Сбросить код</button>}
       {codeQuery.trim()&&selection.rows.length>0&&<span role="status">{rows.length?'Найдено в блоке · '+rows.length:'В выбранном блоке совпадений нет.'}</span>}
     </div>}
     {materialStatus==='ready'&&!selection.rows.length&&!invalidYear&&<p role="status">{year?'Нет подтверждённых материалов для этого года.':'В этом разделе пока нет подтверждённых материалов.'}</p>}
     <div className="stack">{rows.slice(activePage*20,activePage*20+20).map(p=>{
       const key=p.ref.id+'/'+p.ref.version;
       return <button type="button" className="btn ghost" key={key} ref={returnTo.current===key?returnLink:undefined}
         onClick={()=>{returnTo.current=key;wantFocus.current=true;setSection('overview');setSelected(p)}}>{p.title}</button>;
     })}</div>
     {groupPages>1&&<div className="row"><button type="button" className="btn ghost small" disabled={activePage===0} onClick={()=>setPage(activePage-1)}>Предыдущая</button>
       <span>{activePage+1} / {groupPages}</span><button type="button" className="btn ghost small" disabled={activePage+1>=groupPages} onClick={()=>setPage(activePage+1)}>Следующая</button></div>}
     {channelId==='codes'&&brand&&model&&!invalidYear&&<><span className="note">Общий поиск охватывает все блоки выбранной модели. Проверьте прежний код или оставьте поле пустым, чтобы посмотреть коды модели. Запрос отправляется после нажатия кнопки поиска.</span><button type="button" className="btn ghost small"
       onClick={()=>onCodes({kind:brand.kind,make:brand.label,model:model.label,year})}>Поиск кодов по этой модели</button></>}
   </>}
   {shown&&<><button type="button" className="btn ghost small" onClick={()=>{wantFocus.current=true;setSelected(null)}}>К материалам раздела</button>
     <TechMaterialVersion key={shown.ref.id+'/'+shown.ref.version} audience={audience} id={shown.ref.id} version={shown.ref.version} embedded section={section} onSectionChange={setSection} onRelatedMaterialOpen={openRelated}/></>}
  </>}
 </section>;
}
