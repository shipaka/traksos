import {useEffect,useRef} from 'react';
import {ApiError,get} from '../api.ts';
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
  },JSON.stringify([audience,id,version]));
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
