import {useId,useRef,useState} from 'react';
import {ApiError,get,post} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {techMaterialPath} from './techMaterialVersion.tsx';
import {TechBaseDtc} from './techBaseDtc.tsx';

type MaterialRef={id:string;version:string;title:string;system:string};
type ContextResponse={id:string;context:{make:string;model:string;year:number}|null;materials:MaterialRef[];referenceServices?:string[];referenceService?:string;originalService?:string};
const REFERENCE_LABELS:Record<string,string>={electric:"Электрика",diag:"Диагностика",air:"Пневматика",autonomy:"Автономка",tyre:"Шиномонтаж",hydraulics:"Гидравлика",ecu:"Блоки управления"};
export function OrderTechBaseContext({orderId}:{orderId:string}){
 const [open,setOpen]=useState(false);
 const id=useId();
 return <section className="stack" aria-label="ТехБаза по заявке">
   <button type="button" className="btn ghost small" aria-expanded={open} aria-controls={id}
     onClick={()=>setOpen(!open)}>{open?'Скрыть материалы по заявке':'Материалы по машине из заявки'}</button>
   <div id={id} hidden={!open}>{open&&<ReadContext key={orderId} orderId={orderId}/>}</div>
 </section>;
}
function ReadContext({orderId}:{orderId:string}){
 const [codesOpen,setCodesOpen]=useState(false),codesId=useId();
 const [specialty,setSpecialty]=useState('');
 const read=usePrivateRead(async()=>{
   try{
     const r=await get<ContextResponse>('/api/techbase/orders/'+encodeURIComponent(orderId)+'/materials'+(specialty?'?specialty='+encodeURIComponent(specialty):''));
     if(!r||r.id!==orderId||!Array.isArray(r.materials)||r.materials.length>20||
        (r.context!==null&&(!r.context||![r.context.make,r.context.model].every(v=>typeof v==='string'&&v.trim().length>0&&v.length<=120&&!/[\u0000-\u001f\u007f]/.test(v))||
          !Number.isInteger(r.context.year)||r.context.year<1900||r.context.year>2100))||
        (r.referenceServices!==undefined&&(!Array.isArray(r.referenceServices)||r.referenceServices.length<2||
          r.referenceServices.some(s=>!Object.prototype.hasOwnProperty.call(REFERENCE_LABELS,s))||!r.referenceServices.includes(r.referenceService??'')||
          !r.referenceServices.includes(r.originalService??'')||!!specialty&&r.referenceService!==specialty))||
        (!!specialty&&r.referenceServices===undefined)||
        !r.materials.every(x=>x&&typeof x.title==='string'&&typeof x.system==='string'&&techMaterialPath('master',x.id,x.version)))
       throw new Error('Invalid order material response');
     return {r,unavailable:false};
   }catch(error){
     if(error instanceof ApiError&&[401,403,404].includes(error.status))return {r:null,unavailable:true};
     throw error;
   }
 },JSON.stringify([orderId,specialty]),e=>(e.type==='order'&&e.orderId===orderId)||e.type==='connection_restored'&&!!e.reconnected);
 const r=read.data?.r;
 return <div className="stack">
   {read.loading?<p role="status">Проверяем машину из этой заявки…</p>
     :read.error?<><p role="status">Не удалось подтвердить материалы для заявки.</p>
       <button type="button" className="btn ghost small" onClick={()=>void read.reload()}>Повторить проверку материалов</button></>
     :read.data?.unavailable?<><p role="status">Материалы по этой заявке недоступны.</p>{specialty&&<button type="button" className="btn ghost small" onClick={()=>setSpecialty('')}>К исходной специализации</button>}</>
     :!r?.context?<p role="status">В заявке не подтверждены марка, модель и год. Можно открыть общий справочник.</p>
     :<><b>{r.context.make} · {r.context.model} · {r.context.year}</b>
       {r.referenceServices&&<label>Специализация материалов<select className="field" aria-label="Специализация материалов" value={r.referenceService} onChange={e=>setSpecialty(e.target.value===r.originalService?'':e.target.value)}>{r.referenceServices.map(s=><option key={s} value={s}>{REFERENCE_LABELS[s]}</option>)}</select></label>}
       <span className="note">Справка по модели. Совместимость по VIN и ЭБУ не подтверждается этим подбором.</span>
       <button type="button" className="btn ghost small" aria-expanded={codesOpen} aria-controls={codesId}
         onClick={()=>setCodesOpen(v=>!v)}>{codesOpen?'Скрыть поиск кода':'Найти код по машине из заявки'}</button>
       <div id={codesId} hidden={!codesOpen}>{codesOpen&&
         <TechBaseDtc key={JSON.stringify([orderId,r.context.make,r.context.model,r.context.year])} audience="master"
           initialMake={r.context.make} initialModel={r.context.model} initialYear={r.context.year} fixedOrderVehicle />}
       </div>
       {r.materials.length?r.materials.map(m=><a className="linkrow" key={m.id+':'+m.version}
         href={techMaterialPath('master',m.id,m.version)!}>{m.title} · {m.system} · {m.version} →</a>)
         : <><p role="status">Нет подтверждённых материалов для этой машины и вида работы.</p>
         {(!r.referenceServices||r.referenceService===r.originalService)&&<ReportGap orderId={orderId}/>}</>}</>}
 </div>;
}

function ReportGap({orderId}:{orderId:string}){
 const lock=useRef(false);
 const [phase,setPhase]=useState<'ready'|'sending'|'recorded'|'unconfirmed'|'offline'>('ready');
 return <div className="stack">
   <button type="button" className="btn ghost small" aria-disabled={phase==='sending'||phase==='recorded'} onClick={async ()=>{
     if(lock.current||phase==='recorded')return;
     lock.current=true;setPhase('sending');
     try{
       const r=await post<{recorded:boolean}>('/api/techbase/orders/'+encodeURIComponent(orderId)+'/material-gap',{});
       if(r?.recorded!==true)throw new Error('Unconfirmed gap response');
       setPhase('recorded');
     }catch(e){
       setPhase(e instanceof ApiError&&[401,403,404,409].includes(e.status)?'unconfirmed':'offline');
     }finally{lock.current=false;}
   }}>{phase==='sending'?'Отправляем…':'Сообщить, что не хватает материала'}</button>
   <span className="note" role="status">{phase==='recorded'?'Пробел зарегистрирован. Номер заявки и данные клиента не добавлены.'
     :phase==='unconfirmed'?'Пробел не зарегистрирован: не удалось подтвердить машину и доступ. Откройте материалы заново.'
     :phase==='offline'?'Не удалось подтвердить отправку. Можно повторить: запись не продублируется.':''}</span>
 </div>;
}
