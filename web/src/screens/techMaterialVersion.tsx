import {useEffect,useId,useRef,useState} from 'react';
import {ApiError,get} from '../api.ts';
import {useMe} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {TechMaterialFigure,validIllustratedMaterial} from './techMaterialFigure.tsx';

type Audience='driver'|'master';
type Material={id:string;version:string;audience:Audience;title:string;system:string;warning:string;
  vehicleMake:string|null;componentMake:string|null;models:string[];
  modelYearFrom?:number;modelYearTo?:number;illustratedMaterial:unknown};
const exact=(id:unknown,version:unknown)=>typeof id==='string'&&/^[a-z0-9][a-z0-9-]{0,95}$/.test(id)
  &&typeof version==='string'&&/^r[1-9][0-9]{0,5}$/.test(version);
export function techMaterialPath(audience:Audience,id:string,version:string){
  return exact(id,version)?'#/techbase/'+audience+'/material/'+id+'/'+version:null;
}
export function TechMaterialVersion({id,version,audience}:{id?:string;version?:string;audience:Audience}){
  const {me}=useMe();
  const valid=exact(id,version);
  const title=useRef<HTMLHeadingElement>(null);
  const retryFocus=useRef(false);
  const resource=usePrivateRead(async()=>{
    if(!valid)return {item:null,missing:true};
    try{
      const data=await get<Material>('/api/techbase/materials/'+id+'/'+version+'?audience='+audience);
      if(!data||data.id!==id||data.version!==version||data.audience!==audience||
        ![data.title,data.system,data.warning].every(x=>typeof x==='string')||
        !Array.isArray(data.models)||!data.models.every(x=>typeof x==='string')||
        ![data.vehicleMake,data.componentMake].every(x=>x===null||typeof x==='string')||
        ![data.modelYearFrom,data.modelYearTo].every(x=>x===undefined||(typeof x==='number'&&Number.isInteger(x)))||
        !validIllustratedMaterial(data.illustratedMaterial)||data.illustratedMaterial.status!=='approved')
          throw new Error('Invalid material response');
      return {item:data,missing:false};
    }catch(error){
      if(error instanceof ApiError&&error.status===404)return {item:null,missing:true};
      if(error instanceof ApiError&&(error.status===401||error.status===403))return {item:null,missing:false,denied:true};
      throw error;
    }
  },JSON.stringify([me?.id,audience,id,version]));
  useEffect(()=>{
    if(!resource.data?.item||!retryFocus.current)return;
    retryFocus.current=false;
    if(document.activeElement===document.body)title.current?.focus({preventScroll:true});
  },[resource.data]);
  const d=resource.data?.item;
  return <main className="stack techbase-page">
    <a className="btn ghost small" href={'#/techbase/'+audience}>К материалам ТехБазы</a>
    {d&&validIllustratedMaterial(d.illustratedMaterial)?
      <article className="card stack techbase-document">
        <h1 ref={title} tabIndex={-1}>{d.title}</h1>
        <p className="note">{[d.vehicleMake||d.componentMake,...d.models,d.system].filter(Boolean).join(' · ')}</p>
        <p className="note">{d.modelYearFrom||d.modelYearTo?'Годы: '+(d.modelYearFrom??'не указан')+' — '+(d.modelYearTo??'не указан'):'Точный год источником не подтверждён'} · Версия {d.version}</p>
        <p>{d.warning}</p>
        <TechMaterialFigure material={d.illustratedMaterial}/>
        <RelatedCodes key={JSON.stringify([me?.id,d.audience,d.id,d.version])} material={d}/>
      </article>
    :<section className="card stack">
      <h1>Иллюстрация ТехБазы</h1>
      {resource.loading?<p role="status">Загружаем одну версию материала…</p>
        :resource.error?<><p role="alert">Не удалось загрузить материал. Повторите проверку.</p>
          <button type="button" className="btn ghost small" onClick={()=>{retryFocus.current=true;void resource.reload();}}>Повторить загрузку</button></>
        :resource.data?.denied?<p role="alert">Нет доступа к этому материалу.</p>
        :<p role="status">Схема этой версии недоступна. Другую версию не подставляем.</p>}
    </section>}
  </main>;
}


type RelatedCode={key:string;code:string;ecu:string;protocol:string;title:string;detail:string|null;
  make:string;model:string;system:string;generation:string;variant:string;from:number;to:number};
function validRelatedCode(c:RelatedCode){
  return c&&[c.key,c.code,c.ecu,c.protocol,c.title,c.make,c.model,c.system,c.generation,c.variant].every(x=>typeof x==='string')&&
    (c.detail===null||typeof c.detail==='string')&&Number.isInteger(c.from)&&Number.isInteger(c.to)&&c.from<=c.to;
}
function RelatedCodes({material}:{material:Material}){
  const [open,setOpen]=useState(false);
  const region=useId();
  return <section className="stack" aria-label="Связанные расшифровки">
    <button type="button" className="btn ghost small" aria-expanded={open} aria-controls={region}
      onClick={()=>setOpen(!open)}>{open?'Скрыть связанные коды':'Показать связанные коды'}</button>
    <div id={region} hidden={!open}>{open&&<ReadRelatedCodes material={material}/>}</div>
  </section>;
}
function ReadRelatedCodes({material}:{material:Material}){
  const {id,version,audience}=material;
  const heading=useRef<HTMLHeadingElement>(null),retryFocus=useRef(false);
  const read=usePrivateRead(async()=>{
    try{
      const data=await get<{id:string;version:string;audience:Audience;codes:RelatedCode[]}>
        ('/api/techbase/materials/'+id+'/'+version+'/codes?audience='+audience);
      if(!data||data.id!==id||data.version!==version||data.audience!==audience||
        !Array.isArray(data.codes)||data.codes.length>40||!data.codes.every(validRelatedCode))
          throw new Error('Invalid related code response');
      return {codes:data.codes,unavailable:false};
    }catch(error){
      if(error instanceof ApiError&&[401,403,404].includes(error.status))return {codes:[],unavailable:true};
      throw error;
    }
  },JSON.stringify([id,version,audience]));
  useEffect(()=>{
    if(!read.data||!retryFocus.current)return;
    retryFocus.current=false;
    if(document.activeElement===document.body)heading.current?.focus({preventScroll:true});
  },[read.data]);
  return <div className="stack">
    <h2 tabIndex={-1} ref={heading}>Коды для этой версии схемы</h2>
    {read.loading?<p role="status">Проверяем связи этой версии…</p>
      :read.error?<><p role="status">Не удалось загрузить связанные коды.</p>
        <button type="button" className="btn ghost small" onClick={()=>{retryFocus.current=true;void read.reload();}}>Повторить чтение кодов</button></>
      :read.data?.unavailable?<p role="status">Связи этой версии недоступны. Другую версию не подставляем.</p>
      :!read.data?.codes.length?<p role="status">Для этой версии нет подтверждённых связанных кодов.</p>
      :read.data.codes.map(c=><details key={c.key} className="card">
        <summary>{c.code} · {c.ecu} · {c.title}</summary>
        <p className="note">{[c.make,c.model,c.from===c.to?String(c.from):c.from+'–'+c.to,c.system,c.generation,c.variant,c.protocol].filter(Boolean).join(' · ')}</p>
        {c.detail&&<p>{c.detail}</p>}
      </details>)}
  </div>;
}
