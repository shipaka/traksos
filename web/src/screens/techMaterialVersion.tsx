import {actrosDoorDtcTarget,actrosDoorDtcCodesForNode} from './actrosDoorDtcSketch.tsx';
import {actrosScaFrontReference} from './actrosScaFrontSketch.tsx';
import {actrosCgwRelated,isActrosCgwNetworkSketch} from './actrosCgwNetworkSketch.tsx';
import {actrosClcsValveTargets,actrosClcsValveCodes} from './actrosClcsValveReferences.ts';
import {actrosTcmNodeKey} from './actrosTcmDtcSketch.tsx';
import {useEffect,useId,useRef,useState,type MouseEventHandler} from 'react';
import {ApiError,get} from '../api.ts';
import {useMe} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {readMaterialParameters,readMaterialPneumaticPorts,readMaterialStructure,type MaterialParameter,type MaterialPneumaticPort,type TechMaterialStructure} from './techMaterialStructure20261215.ts';
import {TechMaterialFigure,validIllustratedMaterial} from './techMaterialFigure.tsx';

type Audience='driver'|'master';
type Material={id:string;version:string;audience:Audience;title:string;system:string;warning:string;
  vehicleMake:string|null;componentMake:string|null;models:string[];
  modelYearFrom?:number;modelYearTo?:number;materialStructure?:TechMaterialStructure;materialParameters?:unknown;materialPneumaticPorts?:unknown;illustratedMaterial:unknown};
const exact=(id:unknown,version:unknown)=>typeof id==='string'&&/^[a-z0-9][a-z0-9-]{0,95}$/.test(id)
  &&typeof version==='string'&&/^r[1-9][0-9]{0,5}$/.test(version);
export function techMaterialPath(audience:Audience,id:string,version:string){
  return exact(id,version)?'#/techbase/'+audience+'/material/'+id+'/'+version:null;
}
export type TechMaterialSection='overview'|'location'|'diagram'|'parameters'|'codes';
export function TechMaterialVersion({id,version,audience,embedded=false,section='overview',onSectionChange,onRelatedMaterialOpen}:{
  id?:string;version?:string;audience:Audience;embedded?:boolean;section?:TechMaterialSection;
  onSectionChange?:(section:TechMaterialSection)=>void;
  onRelatedMaterialOpen?:MouseEventHandler<HTMLAnchorElement>;
}){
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
  const Container=embedded?'div':'main';
  const Title=embedded?'h4':'h1';
  return <Container className={embedded?'stack':'stack techbase-page'}>
    {!embedded&&<a className="btn ghost small" href={'#/techbase/'+audience}>К материалам ТехБазы</a>}
    {d&&validIllustratedMaterial(d.illustratedMaterial)?
      <article className="card stack techbase-document">
        <Title ref={title} tabIndex={-1}>{d.title}</Title>
        <p className="note">{[d.vehicleMake||d.componentMake,...d.models,d.system].filter(Boolean).join(' · ')}</p>
        <p className="note">{d.modelYearFrom||d.modelYearTo?'Годы: '+(d.modelYearFrom??'не указан')+' — '+(d.modelYearTo??'не указан'):'Точный год источником не подтверждён'} · Версия {d.version}</p>
        {embedded?<MaterialSections key={d.id+'/'+d.version} material={d} figure={d.illustratedMaterial} requested={section} onSectionChange={onSectionChange} onRelatedMaterialOpen={onRelatedMaterialOpen}/>:
          <><p>{d.warning}</p>
            <TechMaterialFigure material={d.illustratedMaterial}/>
            <MaterialParameters rows={readMaterialParameters(d.materialParameters,d.version)}/>
            <MaterialPneumaticPorts rows={readMaterialPneumaticPorts(d.materialPneumaticPorts,d.version)}/>
            <RelatedCodes key={JSON.stringify([me?.id,d.audience,d.id,d.version])} material={d}/></>}
        <ActrosCabDtcNode material={d}/>
        <ActrosBodyReferenceLinks material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosClcsValveReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosTcmNode material={d}/>
        <ActrosCgwNetworkNodes material={d}/>
        <ActrosAdasRadarCode material={d}/>
        <ActrosScaFrontNodes material={d}/>
        <ActrosDoorGatewayCode material={d}/>
        <ActrosDoorDtcNode material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosHvacY40References material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosClimateLocationReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosHvacPowerReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosClimateAuxiliaryReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosIacReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosWaterHeaterReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosIthNodeReference material={d} onOpen={onRelatedMaterialOpen}/>
      </article>
    :<section className="card stack">
      <Title>Иллюстрация ТехБазы</Title>
      {resource.loading?<p role="status">Загружаем одну версию материала…</p>
        :resource.error?<><p role="alert">Не удалось загрузить материал. Повторите проверку.</p>
          <button type="button" className="btn ghost small" onClick={()=>{retryFocus.current=true;void resource.reload();}}>Повторить загрузку</button></>
        :resource.data?.denied?<p role="alert">Нет доступа к этому материалу.</p>
        :<p role="status">Схема этой версии недоступна. Другую версию не подставляем.</p>}
    </section>}
  </Container>;
}

function ActrosCabDtcNode({material}:{material:Material}){
 if(material.audience!=='master'||material.version!=='r1')return null;
 const target=material.id.startsWith('actros-963-cab-dtc-icuc-')
  ?{id:'mercedes-actros-mp4-cabin-interface-a1-icuc',label:'A1 ICUC — ориентиры ранней панели',scope:'Карта узла раннего исполнения, не расположение повреждения.'}
  :material.id==='actros-963-cab-dtc-cgw-0fffff'
   ?{id:'mercedes-actros-mp4-air-suspension-a26-clcs',label:'A26 CLCS — карта блока',scope:'Расположение проверено только для указанной в карте компоновки.'}
   :material.id==='actros-963-control-dtc-clcs-13f7e9'
    ?{id:'mercedes-actros-mp4-air-suspension-b24-b25-drive-height',label:'B24 и B25 — ориентиры пары',scope:'Код не выбирает сторону; карта расположения ограничена указанным исполнением.'}
    :material.id.startsWith('actros-963-control-dtc-clcs-')
     ?{id:'mercedes-actros-mp4-air-suspension-a26-clcs',label:'A26 CLCS — карта блока',scope:'Расположение A26 проверено только на указанной на карте компоновке.'}
     :material.id.startsWith('actros-963-control-dtc-rcm-')
      ?{id:'mercedes-actros-mp4-b3h-a11-rcm',label:'A11 RCM — карта B3H',scope:'Только вторичный водяной B3H. Карта блока не показывает место повреждения.'}
      :null;
 const href=target&&techMaterialPath('master',target.id,'r1');
 if(!target||!href)return null;
 return <section aria-label="Связанный узел" className="stack">
  <a href={href}>{target.label}</a><p className="note">{target.scope}</p>
 </section>;
}

const rearLampMap='mercedes-actros-mp4-exterior-lighting-rear-lamp-units';
const evaporatorMap='mercedes-actros-mp4-hvac-b929-evaporator';
const bodyReferenceLinks=[
 ['sch-02f2e3',rearLampMap,'E3e5 слева · КЗ на плюс'],
 ['sch-02f2e4',rearLampMap,'E3e5 слева · КЗ на массу'],
 ['sch-02f2e5',rearLampMap,'E3e5 слева · обрыв'],
 ['sch-05f2e3',rearLampMap,'E4e5 справа · КЗ на плюс'],
 ['sch-05f2e4',rearLampMap,'E4e5 справа · КЗ на массу'],
 ['sch-05f2e5',rearLampMap,'E4e5 справа · обрыв'],
 ['hvac-00f0e3',evaporatorMap,'B929 · КЗ на массу'],
 ['hvac-00f0e4',evaporatorMap,'B929 · обрыв или КЗ на плюс'],
] as const;
const actrosBodyCodeId=(key:string)=>'actros-963-body-dtc-'+key;
function ActrosBodyReferenceLinks({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.audience!=='master'||material.version!=='r1')return null;
 const forward=bodyReferenceLinks.find(([key])=>actrosBodyCodeId(key)===material.id);
 if(forward){
   const target=forward[1];
   const href=techMaterialPath('master',target,'r1');
   const label=target===rearLampMap?'E3/E4 · карта задних фонарей тягача':'B929 · карта датчика испарителя';
   return href?<section aria-label="Связанный узел" className="stack">
    <a href={href} onClick={target===evaporatorMap?onOpen:undefined}>{label}</a>
    <p className="note">Карта применимого узла, не место повреждения цепи.</p>
   </section>:null;
 }
 if(material.id===evaporatorMap)return null;
 const reverse=bodyReferenceLinks.filter(([,target])=>target===material.id);
 if(!reverse.length)return null;
 return <details className="card">
   <summary>Связанные ошибки ({reverse.length})</summary>
   <ul aria-label="Точные коды этой карты">{reverse.map(([key,,label])=>{
     const [block,code]=key.split('-');
     const href=techMaterialPath('master',actrosBodyCodeId(key),'r1');
     return href?<li key={key}><a href={href}>{block.toUpperCase()} {code.toUpperCase()} · {label}</a></li>:null;
   })}</ul>
 </details>;
}

function ActrosClcsValveReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 const targets=actrosClcsValveTargets(material);
 if(!targets.length)return null;
 return <section aria-label="Связанные клапанные блоки" className="stack">
  <p className="note">{targets.length===2?'Оба блока возможны: выберите по маркировке и компоновке, не по коду.':'Карта блока не определяет место электрической неисправности.'}</p>
  {targets.map(t=><a key={t.id} onClick={onOpen} href={techMaterialPath('master',t.id,'r1')!}>{t.label}</a>)}
 </section>;
}

function ActrosClcsExactCodes({links,onOpen}:{links:ReturnType<typeof actrosClcsValveCodes>;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 const groups=new Map<string,typeof links>();
 for(const link of links)groups.set(link.group,[...(groups.get(link.group)??[]),link]);
 return <section className="stack" aria-label="Коды клапана A26">
   <p className="note">Код относится к электрической цепи; он не доказывает неисправность клапана.</p>
   {[...groups].map(([group,rows])=><details key={group} className="card">
     <summary>{group} ({rows.length})</summary>
     <p className="note">{rows[0].scope}</p>
     <ul aria-label={group}>
       {rows.map(row=><li key={row.id}><a onClick={onOpen} href={techMaterialPath('master',row.id,'r1')!}>{row.code} · {row.event}</a></li>)}
     </ul>
   </details>)}
 </section>;
}

function ActrosTcmNode({material}:{material:Material}){
 if(material.audience!=='master'||material.version!=='r1')return null;
 const match=/^actros-963-tcm-dtc-([0-9a-f]{6})$/.exec(material.id);
 const ref=match&&actrosTcmNodeKey(match[1]);
 if(!ref)return null;
 const title=ref==='y900-positioner'?'Y900 · позиционер коробки':ref==='b505-oil-temperature'?'B505 · датчик температуры масла':'A5 · блок коробки и разъёмы';
 return <section aria-label="Связанный узел коробки" className="stack">
  <a href={techMaterialPath('master','mercedes-actros-mp4-powershift-'+ref,'r1')!}>{title}</a>
  <p className="note">Это карта узла или блока, записавшего код, не место повреждения цепи.</p>
 </section>;
}

function ActrosCgwNetworkNodes({material}:{material:Material}){
 if(material.audience!=='master'||material.version!=='r1'||!isActrosCgwNetworkSketch(material.illustratedMaterial?.placementSketch))return null;
 const ref=actrosCgwRelated(material.id);
 return <section className="stack" aria-label="Связанные карты CGW">
  <a href={techMaterialPath('master','mercedes-actros-mp4-cab-frame-a2-cgw','r1')!}>A2 · центральный шлюз</a>
  {ref&&<a href={techMaterialPath('master',ref[0],'r1')!}>{ref[1]} · карта применимого исполнения</a>}
  <p className="note">Карты дают ориентиры, но не указывают место повреждения. Применимость адресата сверяйте отдельно.</p>
 </section>;
}

function ActrosAdasRadarCode({material}:{material:Material}){
 if(material.audience!=='master'||material.version!=='r1'||material.id!=='actros-adas-reference-a15')return null;
 return <section className="stack" aria-label="Связанный код шлюза">
  <a href={techMaterialPath('master','actros-cgw-network-dtc-0affff','r1')!}>0AFFFF · CGW не получил обмен с A15</a>
  <p className="note">Это код A2 CGW, не результат самодиагностики радара.</p>
 </section>;
}

function ActrosScaFrontNodes({material}:{material:Material}){
 if(material.audience!=='master'||material.version!=='r1')return null;
 const refs=actrosScaFrontReference(material.id);
 if(!refs)return null;
 return <section className="stack" aria-label="Связанные карты переднего света">
  {refs.map(ref=><a key={ref} href={techMaterialPath('master','mercedes-actros-mp4-exterior-lighting-'+ref,'r1')!}>
    {ref==='headlamps'?'E5/E6 · основные фары':'E50/E51 · противотуманные фары и ДХО'}
  </a>)}
  <p className="note">Ориентиры сборок. Вариант ДХО определяется по исполнению, не по одному коду.</p>
 </section>;
}

function ActrosDoorGatewayCode({material}:{material:Material}){
 if(material.audience!=='master'||material.version!=='r1')return null;
 const code=material.id==='actros-cab-door-a16'?'CCFFFF':material.id==='actros-cab-door-a17'?'CDFFFF':null;
 const href=code?techMaterialPath('master','actros-cgw-network-dtc-'+code.toLowerCase(),'r1'):null;
 if(!href)return null;
 return <section className="stack" aria-label="Связанный код шлюза">
  <a href={href}>{code} · нарушение связи с этим модулем</a>
  <p className="note">Код блока A2 CGW, не самодиагностика двери.</p>
 </section>;
}

function ActrosDoorDtcNode({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.audience!=='master'||material.version!=='r1')return null;
 const ref=actrosDoorDtcTarget(material.id);
 if(!ref)return null;
 return <section className="stack" aria-label="Связанный дверной узел">
  <a href={techMaterialPath('master','actros-cab-door-'+ref[0],'r1')!} onClick={onOpen}>{ref[1]} · применимая карта дверного узла</a>
  <p className="note">Карта показывает назначение и зону узла, не место повреждения.</p>
 </section>;
}

const hvacY40Node='actros-963-hvac-part-y40';
const hvacCodeId=(code:string)=>'actros-963-hvac-dtc-'+code;
const hvacY40Codes=[['21f0e3','КЗ сигнала на массу'],['21f0e4','Обрыв или КЗ сигнала на плюс']] as const;

function ActrosHvacY40References({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 if(hvacY40Codes.some(([code])=>material.id===hvacCodeId(code))){
   const href=techMaterialPath('master',hvacY40Node,'r1');
   return href?<section aria-label="Связанный узел климата" className="stack">
    <a href={href} onClick={onOpen}>Y40 · муфта компрессора</a>
    <p className="note">Ориентир применимого узла D6G/D6H, не место повреждения.</p>
   </section>:null;
 }
 return null;
}

const climateNodeCodes=[
 ['b32','B32 · температура салона','01','sensor'],
 ['b930','B930 · температура воздуха у ног','02','sensor'],
 ['b931','B931 · двухканальный датчик солнца','03','sensor'],
 ['b931','B931 · двухканальный датчик солнца','04','sensor'],
 ['b49','B49 · наружная температура','05','sensor'],
 ['m902','M902 · привод обдува стекла','10','motor'],
 ['m900','M900 · привод рециркуляции','11','motor'],
 ['m905','M905 · привод распределения воздуха','13','motor'],
 ['m901','M901 · привод температуры','12','legacy'],
] as const;
const climateLocations=climateNodeCodes.flatMap(([node,title,stem,kind])=>{
 const motor=kind!=='sensor',ends=motor?['2','3']:['3','4'];
 const events=motor?['Обрыв или КЗ на массу','КЗ на плюс']:['КЗ на массу','Обрыв или КЗ на плюс'];
 return ends.map((end,i)=>{
  const code=stem+'f0e'+end;
  return {node:'actros-963-climate-node-'+node,title,code,event:events[i],
    id:(kind==='legacy'?'actros-963-body-dtc-hvac-':'actros-963-hvac-dtc-')+code};
 });
});
function ActrosClimateLocationReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const forward=climateLocations.find(x=>x.id===material.id);
 if(forward){
   const href=techMaterialPath('master',forward.node,'r1');
   return href?<section aria-label="Расположение узла климата" className="stack">
    <a href={href} onClick={onOpen}>{forward.title}</a>
    <p className="note">Ориентир установленного узла, не точка повреждения.</p>
   </section>:null;
 }
 return null;
}

const hvacPowerReferences=[
 ['22f0e3','КЗ сигнала на массу',['m20']],['22f0e4','Обрыв или КЗ сигнала на плюс',['m20']],
 ['24f0e3','КЗ питания на массу',['b33','b928']],['24f0e4','КЗ питания на плюс',['b33','b928']],
 ['25f0e3','Обрыв или КЗ линии на массу',['y49']],['25f0e4','КЗ линии на плюс',['y49']],
 ['30f0e3','Перенапряжение клеммы 30',['a12b']],['30f0e4','Пониженное напряжение клеммы 30',['a12b']],
 ['31f0e2','Неисправность B928 по A12b',['b928']],['31f0e4','Обрыв или КЗ сигнала на плюс',['b928']],
] as const;
const hvacPowerNodes={
 m20:['actros-963-climate-node-m20','M20 · насос остаточного тепла (D6I)'],
 b33:['actros-963-hvac-part-receiver','B33 · датчик на ресивере (D6G/D6H)'],
 b928:['actros-963-climate-node-b928','B928 · датчик качества воздуха (D6G)'],
 y49:['actros-963-climate-node-y49','Y49 · клапан отопителя'],
 a12b:['mercedes-actros-mp4-hvac-a12b-panel','A12b · блок управления климатом'],
} as const;
function ActrosHvacPowerReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const forward=hvacPowerReferences.find(([code])=>hvacCodeId(code)===material.id);
 if(forward)return <section aria-label="Узлы питания и сигналов климата" className="stack">
   <p className="note">{forward[2].length>1?'Код питания не выбирает B33 или B928. Сверьте установленные узлы.':'Ориентир применимого узла, не точка повреждения.'}</p>
   {forward[2].map(key=>{const [id,label]=hvacPowerNodes[key];return <a key={id} onClick={onOpen} href={techMaterialPath('master',id,'r1')!}>{label}</a>;})}
 </section>;
 return null;
}

type ExactHvacLink={id:string;code:string;label:string};
function exactHvacLinksFor(material:Material):ExactHvacLink[]{
 if(material.version!=='r1'||material.audience!=='master')return [];
 const rows:ExactHvacLink[]=[];
 if(material.id===hvacY40Node){
   for(const [code,label] of hvacY40Codes)rows.push({id:hvacCodeId(code),code,label});
 }
 if(material.id===evaporatorMap){
   for(const [key,target,label] of bodyReferenceLinks)if(target===evaporatorMap)
     rows.push({id:actrosBodyCodeId(key),code:key.slice(5),label});
 }
 for(const row of climateLocations)if(row.node===material.id){
   const side=row.code.startsWith('03')?'Левый канал · ':row.code.startsWith('04')?'Правый канал · ':'';
   rows.push({id:row.id,code:row.code,label:side+row.event});
 }
 for(const [code,label,keys] of hvacPowerReferences)if(keys.some(key=>hvacPowerNodes[key][0]===material.id))
   rows.push({id:hvacCodeId(code),code,label:label+(keys.length>1?' (B33 или B928)':'')});
 return [...new Map(rows.map(row=>[row.id,row])).values()].sort((a,b)=>a.code.localeCompare(b.code,'ru',{numeric:true}));
}

const auxClimateTargets={
 a41:['actros-963-climate-node-a41','A41 · накопитель холода D6H'],
 d6h:['actros-963-hvac-part-d6h-exchanger','Теплообменник D6H'],
 heat:['actros-963-hvac-part-aux-exchanger','Теплообменник D6M/D6N'],
 burner:['actros-963-hvac-part-aux-burner','Горелка и жаровая труба D6M/D6N'],
} as const;
const auxClimateLinks=[
 ['a14','a41'],['a41b1','a41'],['a41m1','a41'],['a41y1','a41'],
 ['b908','d6h'],['b909','d6h'],['m904','d6h'],
 ['a901b2','heat'],['a901b3','heat'],['a901m1','burner'],['a901m2','heat'],
] as const;
function ActrosClimateAuxiliaryReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const mapping=auxClimateLinks.find(([id])=>material.id==='actros-963-climate-aux-'+id);
 if(!mapping)return null;
 const [id,label]=auxClimateTargets[mapping[1]];
 const href=techMaterialPath('master',id,'r1');
 return href?<section aria-label="Связанный контур климата" className="stack">
   <a href={href} onClick={onOpen}>{label}</a>
   <p className="note">Отдельная карта узла. Сверьте исполнение, не считайте её схемой разборки.</p>
 </section>:null;
}

const waterHeaterPrefix='actros-963-water-heater-';
const waterHeaterTargets={
 a901:[waterHeaterPrefix+'a901','A901 · расположение отопителя'],
 a13:[waterHeaterPrefix+'a13','A13 · блок ITH'],
 a901b1:[waterHeaterPrefix+'a901b1','A901 B1 · датчик выхлопа'],
 a901e:[waterHeaterPrefix+'a901e','A901 E · свеча накаливания'],
 'fuel-m2':[waterHeaterPrefix+'fuel-m2','M2 · дозирующий насос топлива'],
 combustion:[waterHeaterPrefix+'combustion','A901 · воздух, топливо и выхлоп'],
 coolant:[waterHeaterPrefix+'coolant','A901 · вход и выход жидкости'],
 circulation:[waterHeaterPrefix+'circulation','A901 · циркуляция кабины D6G'],
 pump:['actros-963-climate-aux-a901m2','A901 M2 · насос жидкости'],
 fan:['actros-963-climate-aux-a901m1','A901 M1 · воздух сгорания'],
 b2:['actros-963-climate-aux-a901b2','A901 B2 · температура жидкости'],
 b3:['actros-963-climate-aux-a901b3','A901 B3 · защита от перегрева'],
 burner:['actros-963-hvac-part-aux-burner','Горелка и жаровая труба'],
 exchanger:['actros-963-hvac-part-aux-exchanger','Теплообменник A901'],
 y49:['actros-963-climate-node-y49','Y49 · клапан отопителя'],
} as const;
const waterHeaterLinks={
 a901:['a13','combustion','coolant'],
 a13:['a901','a901b1','a901e','b2','b3'],
 a901b1:['a13','combustion'],
 a901e:['a13','burner'],
 'fuel-m2':['combustion','pump'],
 combustion:['a901','a901b1','fuel-m2','fan'],
 coolant:['a901','circulation','b2'],
 circulation:['coolant','pump','y49','exchanger'],
 s914:['a13'],
 s915:['a13'],
} satisfies Record<string,readonly (keyof typeof waterHeaterTargets)[]>;
function ActrosWaterHeaterReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(waterHeaterPrefix))return null;
 const suffix=material.id.slice(waterHeaterPrefix.length);
 if(!Object.prototype.hasOwnProperty.call(waterHeaterLinks,suffix))return null;
 return <section aria-label="Связанные узлы отопителя" className="stack">
  {waterHeaterLinks[suffix as keyof typeof waterHeaterLinks].map(key=>{
   const [id,label]=waterHeaterTargets[key];
   const href=techMaterialPath('master',id,'r1');
   return href?<a key={id} href={href} onClick={onOpen}>{label}</a>:null;
  })}
 </section>;
}

const ithDtcPrefix='actros-963-ith-dtc-';
const ithTargets=[
 ['a13',['1CF0E0','1DF0E1']],
 ['pump',['1EF0E6','1FF0E5']],
 ['fuel-m2',['20F0E6','21F0E5']],
 ['fan',['22F0E6','23F0E5','2CF0E7','2DF0E7']],
 ['a901e',['24F0E6','25F0E5']],
 ['a901b1',['26F0E6','27F0E5']],
 ['b2',['28F0E6','29F0E5']],
 ['b3',['0AF0E7','2AF0E6']],
] as const;
function ActrosIthNodeReference({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(ithDtcPrefix))return null;
 const code=material.id.slice(ithDtcPrefix.length).toUpperCase();
 const node=ithTargets.find(([,codes])=>codes.some(c=>c===code))?.[0];
 if(!node)return null;
 const [id,label]=waterHeaterTargets[node],href=techMaterialPath('master',id,'r1');
 return href?<section aria-label="Узел ошибки ITH" className="stack">
  <a href={href} onClick={onOpen}>{label}</a>
  {code==='0AF0E7'&&<p className="note">B3 — один из двух вариантов этой ошибки, не подтверждение поломки.</p>}
 </section>:null;
}
function exactIthCodes(material:Material){
 if(material.version!=='r1'||material.audience!=='master')return [];
 return ithTargets.filter(([node])=>waterHeaterTargets[node][0]===material.id)
  .flatMap(([,codes])=>codes.map(code=>({code,id:ithDtcPrefix+code.toLowerCase()})));
}

const iacNodeRows=[
 ['00','actros-963-climate-aux-a41b1','A41 b1 · температура теплоносителя'],
 ['01','actros-963-climate-aux-b908','B908 · вход воздуха'],
 ['02','actros-963-climate-aux-b909','B909 · выход воздуха'],
 ['20','actros-963-climate-aux-a41y1','A41 y1 · клапан хладагента'],
 ['21','actros-963-hvac-part-d6h-y27','Y27 · переключающий клапан D6H'],
 ['22','actros-963-climate-aux-a41m1','A41 m1 · насос смеси'],
 ['23','actros-963-climate-aux-m904','M904 · вентилятор D6H'],
 ['30','actros-963-climate-aux-a14','A14 · блок IAC, не точка замера'],
] as const;
function exactIacCodes(material:Material){
 if(material.version!=='r1'||material.audience!=='master')return [];
 return iacNodeRows.filter(([,id])=>id===material.id).flatMap(([stem])=>['3','4'].map(tail=>{
  const code=stem+'F0E'+tail;
  const label=stem==='30'?(tail==='3'?'Перенапряжение':'Пониженное напряжение'):
   stem==='23'?(tail==='3'?'Обрыв или КЗ на массу':'КЗ на плюс'):(tail==='3'?'КЗ на массу':'Обрыв или КЗ на плюс');
  return {id:'actros-963-iac-dtc-'+code.toLowerCase(),code:code.toUpperCase(),label};
 }));
}
function ActrosIacReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const match=/^actros-963-iac-dtc-(\d{2})f0e[34]$/.exec(material.id);
 const row=match&&iacNodeRows.find(([stem])=>stem===match[1]);
 if(!row)return null;
 const href=techMaterialPath('master',row[1],'r1');
 return href?<section aria-label="Связанный узел D6H" className="stack">
  <a href={href} onClick={onOpen}>{row[2]}</a>
  <p className="note">Только D6H с A14 IAC. Это не место неисправности.</p>
 </section>:null;
}

function MaterialParameters({rows}:{rows:readonly MaterialParameter[]}){
  if(!rows.length)return null;
  return <section className="stack" aria-label="Подтверждённые характеристики">
    <dl>{rows.map(({label,value,unit,condition},i)=><div key={i}>
      <dt>{label}</dt><dd><strong>{value} {unit}</strong><p className="note">{condition}</p></dd>
    </div>)}</dl>
  </section>;
}

function MaterialPneumaticPorts({rows}:{rows:readonly MaterialPneumaticPort[]}){
  if(!rows.length)return null;
  return <section className="stack" aria-label="Пневмоподключения">
    <strong>Пневмоподключения</strong>
    <p className="note">Назначение портов только для указанного исполнения. Не нормы давления и не монтажная схема.</p>
    <dl className="tech-material-port-list">{rows.map(({port,purpose})=><div key={port}>
      <dt>Порт {port}</dt><dd>{purpose}</dd>
    </div>)}</dl>
  </section>;
}

function MaterialSections({material,figure,requested,onSectionChange,onRelatedMaterialOpen}:{
  material:Material;figure:Parameters<typeof TechMaterialFigure>[0]['material'];requested:TechMaterialSection;
  onSectionChange?:(section:TechMaterialSection)=>void;
  onRelatedMaterialOpen?:MouseEventHandler<HTMLAnchorElement>;
}){
  const structure=readMaterialStructure(material.materialStructure,material.version);
  const rows=readMaterialParameters(material.materialParameters,material.version);
  const ports=readMaterialPneumaticPorts(material.materialPneumaticPorts,material.version);
  const parametersAvailable=rows.length>0||ports.length>0;
  const locationAvailable=!!figure.notes?.placement&&structure?.coverage.location!=='unconfirmed';
  const choices=[
    ['overview','Обзор',true],
    ['location','Расположение',locationAvailable],
    ['diagram','Схема',true],
    ['parameters','Параметры',parametersAvailable],
    ['codes','Коды',true],
  ] as const;
  const section=choices.some(([key,,available])=>key===requested&&available)?requested:'overview';
  useEffect(()=>{
    // Revalidate against the actual r1 response, not the snapshot taken before navigation.
    if(section!==requested)onSectionChange?.(section);
  },[section,requested,onSectionChange]);
  const absent=choices.filter(x=>!x[2]).map(x=>x[1].toLowerCase()).join(', ');
  return <div className="stack" data-location-coverage={structure?.coverage.location}
    data-diagram-coverage={structure?.coverage.diagram} data-parameters-coverage={parametersAvailable?'confirmed':'unconfirmed'}>
    <div role="group" aria-label="Разделы карточки" className="techbase-tree-path tech-material-section-tabs">
      {choices.map(([key,label,available])=><button type="button" key={key} className="btn small ghost tech-material-section-tab"
        aria-pressed={section===key} disabled={!available}
        onClick={()=>onSectionChange?.(key)}>{label}</button>)}
    </div>
    {absent&&<p className="note">Подтверждённых данных пока нет: {absent}.</p>}
    {section==='overview'&&<section aria-label="Обзор материала" className="stack">
      <p>{material.warning}</p>
      {figure.notes&&<><p>{figure.notes.purpose}</p><p>{figure.notes.checks}</p></>}
    </section>}
    {section==='location'&&figure.notes&&<section aria-label="Расположение узла"><p>{figure.notes.placement}</p></section>}
    {section==='diagram'&&<>{structure?.coverage.diagram==='functional'&&<p className="note">Функциональная карта. Трасса и распиновка не подтверждены.</p>}
      <TechMaterialFigure material={figure}/></>}
    {section==='parameters'&&<><MaterialParameters rows={rows}/><MaterialPneumaticPorts rows={ports}/></>}
    {section==='codes'&&<ReadRelatedCodes material={material} onOpen={onRelatedMaterialOpen}/>}
  </div>;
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
function ReadRelatedCodes({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
  const {id,version,audience}=material;
  const exactLinks=actrosClcsValveCodes(material);
  const hvacLinks=exactHvacLinksFor(material);
  const iacLinks=exactIacCodes(material);
  const ithLinks=exactIthCodes(material);
  const doorLinks=audience==='master'&&version==='r1'?actrosDoorDtcCodesForNode(id):[];
  const hasExactLinks=exactLinks.length+hvacLinks.length+iacLinks.length+ithLinks.length+doorLinks.length>0;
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
    {exactLinks.length>0&&<ActrosClcsExactCodes links={exactLinks} onOpen={onOpen}/>}
    {hvacLinks.length>0&&<ul aria-label="Точные коды HVAC A12b">{hvacLinks.map(row=><li key={row.id}>
      <a href={techMaterialPath('master',row.id,'r1')!} onClick={onOpen}>HVAC {row.code.toUpperCase()} · {row.label}</a>
    </li>)}</ul>}
    {iacLinks.length>0&&<ul aria-label="Точные коды IAC A14">{iacLinks.map(row=><li key={row.id}>
      <a href={techMaterialPath('master',row.id,'r1')!} onClick={onOpen}>IAC {row.code} · {row.label}</a>
    </li>)}</ul>}
    {ithLinks.length>0&&<ul aria-label="Точные коды ITH A13">{ithLinks.map(row=><li key={row.id}>
      <a href={techMaterialPath('master',row.id,'r1')!} onClick={onOpen}>ITH {row.code}</a>
    </li>)}</ul>}
    {doorLinks.length>0&&<ul aria-label="Точные дверные коды A16 и A17">
      {doorLinks.map(row=><li key={row.id}><a href={techMaterialPath('master',row.id,'r1')!} onClick={onOpen}>
       {row.ecu} {row.code} · {row.target} · {row.event}
      </a></li>)}
    </ul>}
    {read.loading?<p role="status">{hasExactLinks?'Проверяем дополнительные расшифровки…':'Проверяем связи этой версии…'}</p>
      :read.error?<><p role="status">{hasExactLinks?'Не удалось загрузить дополнительные расшифровки.':'Не удалось загрузить связанные коды.'}</p>
        <button type="button" className="btn ghost small" onClick={()=>{retryFocus.current=true;void read.reload();}}>Повторить чтение кодов</button></>
      :read.data?.unavailable?<p role="status">{hasExactLinks?'Дополнительные расшифровки этой версии недоступны.':'Связи этой версии недоступны. Другую версию не подставляем.'}</p>
      :!read.data?.codes.length?(hasExactLinks?null:<p role="status">Для этой версии нет подтверждённых связанных кодов.</p>)
      :[...read.data.codes].sort((a,b)=>a.code.localeCompare(b.code,'ru',{numeric:true})||a.ecu.localeCompare(b.ecu,'ru',{numeric:true})).map(c=><details key={c.key} className="card">
        <summary>{c.code} · {c.ecu} · {c.title}</summary>
        <p className="note">{[c.make,c.model,c.from===c.to?String(c.from):c.from+'–'+c.to,c.system,c.generation,c.variant,c.protocol].filter(Boolean).join(' · ')}</p>
        {c.detail&&<p>{c.detail}</p>}
      </details>)}
  </div>;
}
