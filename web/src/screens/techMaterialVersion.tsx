import {TechBaseRepairDetail} from './techBaseRepairDetail.tsx';
import {isMaz5440SBrakePanel} from './maz5440SBrakeIndicatorSketch.tsx';
import {actrosDoorDtcTarget,actrosDoorDtcCodesForNode} from './actrosDoorDtcSketch.tsx';
import {actrosScaFrontReference} from './actrosScaFrontSketch.tsx';
import {actrosCgwRelated,isActrosCgwNetworkSketch} from './actrosCgwNetworkSketch.tsx';
import {actrosClcsValveTargets,actrosClcsValveCodes} from './actrosClcsValveReferences.ts';
import {actrosTcmNodeKey} from './actrosTcmDtcSketch.tsx';
import {useEffect,useId,useLayoutEffect,useRef,useState,type MouseEventHandler} from 'react';
import {ApiError,get} from '../api.ts';
import {useMe} from '../ui.tsx';
import {usePrivateRead} from './privateRead20261124.ts';
import {openedTechBaseReference,techBaseRecentKey} from './techBaseRecent.ts';
import {readMaterialParameters,readMaterialPneumaticPorts,readMaterialStructure,type MaterialParameter,type MaterialPneumaticPort,type TechMaterialStructure} from './techMaterialStructure20261215.ts';
import {TechMaterialFigure,validIllustratedMaterial} from './techMaterialFigure.tsx';

type Audience='driver'|'master';
const isFamilyIdentity=(structure:TechMaterialStructure|null,figure:Parameters<typeof TechMaterialFigure>[0]['material'])=>
  !figure.placementSketch&&structure?.coverage.location==='unconfirmed'&&structure.coverage.diagram==='functional'&&
  ['gaz-valdai-family-identity','dongfeng-family-identity','jac-family-identity','faw-family-identity'].includes(structure.block.id);
const hasApprovedIsuzuReference=(m:{id:string;version:string;audience:Audience})=>
 m.id==='isuzu-n-4hk1-nox-v1403'&&m.version==='r1'&&m.audience==='master';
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
  const recentKey=techBaseRecentKey(audience);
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
        ![data.modelYearFrom,data.modelYearTo].every(x=>x===undefined||(typeof x==='number'&&Number.isInteger(x)&&x>=1900&&x<=2100))||
        (data.modelYearFrom!==undefined&&data.modelYearTo!==undefined&&data.modelYearFrom>data.modelYearTo)||
        !validIllustratedMaterial(data.illustratedMaterial)||data.illustratedMaterial.status!=='approved')
          throw new Error('Invalid material response');
      return {item:data,missing:false};
    }catch(error){
      if(error instanceof ApiError&&error.status===404)return {item:null,missing:true};
      if(error instanceof ApiError&&(error.status===401||error.status===403))return {item:null,missing:false,denied:true};
      throw error;
    }
  },JSON.stringify([me?.id,audience,id,version,recentKey]));
  useEffect(()=>{
    if(!resource.data?.item||!retryFocus.current)return;
    retryFocus.current=false;
    if(document.activeElement===document.body)title.current?.focus({preventScroll:true});
  },[resource.data]);
  const d=resource.data?.item;
  // Register the exact successful view in the same commit as the heading,
  // before a fast Back can unmount it. The session/audience checks are unchanged.
  useLayoutEffect(()=>{
    if(me?.id&&d)openedTechBaseReference(audience,recentKey,d);
  },[me?.id,d,audience,recentKey]);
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
            <TechMaterialFigure material={d.illustratedMaterial} zoomApprovedReference={hasApprovedIsuzuReference(d)} familyIdentity={isFamilyIdentity(readMaterialStructure(d.materialStructure,d.version),d.illustratedMaterial)}/>
            <MaterialParameters rows={readMaterialParameters(d.materialParameters,d.version)}/>
            <MaterialPneumaticPorts rows={readMaterialPneumaticPorts(d.materialPneumaticPorts,d.version)}/>
            <RelatedCodes key={JSON.stringify([me?.id,d.audience,d.id,d.version])} material={d}/></>}
        <MazLampProtectionLinks material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosCabDtcNode material={d}/>
        <ActrosBodyReferenceLinks material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosClcsValveReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosTcmNode material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosTcmSharedSensorLinks material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosTcmSensorReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosShiftNodeReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosY900AirReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosTcmSingleValveReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosTcmValveReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosCpcPedalReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosEapuFunctionReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosRollReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosEspReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosB3hNodeReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosB3hRcmReferences material={d} onOpen={onRelatedMaterialOpen}/>
        <ActrosCgwNetworkNodes material={d}/>
        <ActrosAdasRadarCode material={d}/>
        <ActrosScaFrontNodes material={d}/>
        <ActrosDoorGatewayCode material={d}/>
        <ActrosDoorDtcNode material={d} onOpen={onRelatedMaterialOpen}/>
        <MazHvacDisplayReferences material={d} onOpen={onRelatedMaterialOpen}/>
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
const mazLampProtection=[
 ['low','Ближний свет','f19','F19 · ближний слева'],['low','Ближний свет','f20','F20 · ближний справа'],
 ['high','Дальний свет','f21','F21 · дальний слева'],['high','Дальний свет','f25','F25 · дальний справа'],
 ['front-marker','Передний габарит','f26','F26 · габариты слева'],['front-marker','Передний габарит','f28','F28 · габариты справа'],
 ['front-fog','Передние ПТФ','f7','F7 · передние противотуманные фары'],
 ['reverse','Задний ход','f9','F9 · свет заднего хода'],['stop','Стоп-сигнал тягача','f29','F29 · стоп-сигнал тягача'],
 ['rear-fog','Задняя ПТФ','f8','F8 · задние противотуманные фонари'],
] as const;
function MazLampProtectionLinks({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.audience!=='master'||material.version!=='r1')return null;
 const lamp='maz-5440-s-lamp-',fuse='maz-5440-s-lower-';
 const links=mazLampProtection.flatMap<{id:string;label:string}>(([node,nodeLabel,key,keyLabel])=>material.id===lamp+node
  ? [{id:fuse+key,label:keyLabel}]:material.id===fuse+key?[{id:lamp+node,label:nodeLabel}]:[]);
 if(!links.length)return null;
 return <section aria-label="Лампа и защита тягача" className="stack">
  {links.map(({id,label})=><a key={id} href={techMaterialPath('master',id,'r1')??undefined} onClick={onOpen}>{label}</a>)}
  <p className="note">Связь по назначению в этом исполнении; не трасса проводки и не место повреждения.</p>
 </section>;
}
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

function ActrosTcmNode({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.audience!=='master'||material.version!=='r1')return null;
 const match=/^actros-963-tcm-dtc-([0-9a-f]{6})$/.exec(material.id);
 const ref=match&&actrosTcmNodeKey(match[1]);
 if(!ref)return null;
 const title=ref==='y900-positioner'?'Y900 · позиционер коробки':ref==='b505-oil-temperature'?'B505 · датчик температуры масла':'A5 · блок коробки и разъёмы';
 return <section aria-label="Связанный узел коробки" className="stack">
  <a href={techMaterialPath('master','mercedes-actros-mp4-powershift-'+ref,'r1')!} onClick={onOpen}>{title}</a>
  <p className="note">Это карта узла или блока, записавшего код, не место повреждения цепи.</p>
 </section>;
}

const tcmReferenceStem='actros-963-tcm-dtc-';
const tcmShiftPlus='КЗ на плюс',tcmShiftGround='КЗ на массу';
const tcmPartPrefix='actros-963-shift-node-';
const tcmPowerShiftPrefix='mercedes-actros-mp4-powershift-';
const tcmSharedGroups=[
 {keys:[['01f5e3',tcmShiftPlus],['01f5e4',tcmShiftGround]],
  targets:[
   [tcmPartPrefix+'y900-b1','Y900 b1 · ход делителя'],
   [tcmPartPrefix+'y900-b2','Y900 b2 · включение передачи'],
   [tcmPartPrefix+'y900-b3','Y900 b3 · выбор ряда'],
  ],
  overview:tcmPowerShiftPrefix+'y900-positioner',
  note:'Общее питание трёх датчиков Y900. Код не выбирает b1, b2 или b3.'},
 {keys:[['02f5e3',tcmShiftPlus],['02f5e4',tcmShiftGround]],
  targets:[[tcmPartPrefix+'b503','B503 · ход выжимного механизма']],
  overview:null,
  note:'Питание обоих каналов B503. Код не выбирает канал и не доказывает механическую поломку сцепления.'},
] as const;
const tcmOtherCodes=[
 [tcmPowerShiftPrefix+'b505-oil-temperature',[
  ['09f5e3','Обрыв или КЗ на плюс'],['09f5e4',tcmShiftGround],['09f5eb','Недостоверный сигнал'],['09f5f2','Низкое напряжение сигнала']]],
 [tcmPowerShiftPrefix+'a5-tcm',[
  ['09f2e5','Обрыв 30A'],['0af2e5','Обрыв 30B'],['0bf2e5','Обрыв 31A'],['0cf2e5','Обрыв 31B'],
  ['0df2e3','Повышенное напряжение 30'],['0df2e4','Пониженное напряжение 30'],['0ef2e3','Повышенное напряжение 15'],['0ef2e4','Пониженное напряжение 15']]],
] as const;
function ActrosTcmSharedSensorLinks({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(tcmReferenceStem))return null;
 const suffix=material.id.slice(tcmReferenceStem.length);
 const group=tcmSharedGroups.find(g=>g.keys.some(([key])=>key===suffix));
 if(!group)return null;
 return <section aria-label="Датчики общей цепи TCM" className="stack">
  <p className="note">{group.note}</p>
  {group.targets.map(([id,label])=><a key={id} href={techMaterialPath('master',id,'r1')!} onClick={onOpen}>{label}</a>)}
 </section>;
}
function exactTcmLinks(material:Material){
 if(material.version!=='r1'||material.audience!=='master')return [];
 const group=tcmSharedGroups.find(g=>g.overview===material.id||g.targets.some(([id])=>id===material.id));
 const matches=group?.keys??tcmOtherCodes.find(([id])=>id===material.id)?.[1]??[];
 return matches.map(([key,event])=>({id:tcmReferenceStem+key,code:key.toUpperCase(),event,note:group?.note}));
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

const shiftNodePrefix='actros-963-shift-node-';
const shiftTargets={
 b18:[shiftNodePrefix+'b18','B18 · скорость выходного вала'],
 b503:[shiftNodePrefix+'b503','B503 · ход выжимного механизма'],
 b504:[shiftNodePrefix+'b504','B504 · ход группы диапазонов'],
 bearing:[shiftNodePrefix+'bearing','Центральный пневматический выжимной'],
 range:[shiftNodePrefix+'range-module','Модуль диапазонов 715.352'],
 positioner:['mercedes-actros-mp4-powershift-y900-positioner','Y900 · общий вид позиционера'],
 tcm:['mercedes-actros-mp4-powershift-a5-tcm','A5 · блок TCM'],
 oil:['mercedes-actros-mp4-powershift-b505-oil-temperature','B505 · температура масла'],
 b1:[shiftNodePrefix+'y900-b1','Y900 b1 · ход делителя'],
 b2:[shiftNodePrefix+'y900-b2','Y900 b2 · ход передачи'],
 b3:[shiftNodePrefix+'y900-b3','Y900 b3 · ход ряда'],
} as const;
const shiftRelations={
 b18:['range'],
 b501:['tcm','oil'],
 b502:['tcm'],
 b503:['bearing','tcm'],
 b504:['range','tcm'],
 bearing:['b503','positioner'],
 'range-module':['b504','b18','positioner'],
 'y900-b1':['positioner','b2','b3'],
 'y900-b2':['positioner','b1','b3'],
 'y900-b3':['positioner','b1','b2'],
} satisfies Record<string,readonly (keyof typeof shiftTargets)[]>;
function ActrosShiftNodeReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(shiftNodePrefix))return null;
 const suffix=material.id.slice(shiftNodePrefix.length);
 if(!Object.prototype.hasOwnProperty.call(shiftRelations,suffix))return null;
 return <section aria-label="Связанные узлы PowerShift 3" className="stack">
  {shiftRelations[suffix as keyof typeof shiftRelations].map(key=>{
   const [id,label]=shiftTargets[key],href=techMaterialPath('master',id,'r1');
   return href?<a key={id} href={href} onClick={onOpen}>{label}</a>:null;
  })}
 </section>;
}

const y900AirPrefix='actros-963-y900-air-';
const y900AirTargets={
 pos:['mercedes-actros-mp4-powershift-y900-positioner','Y900 · общий вид позиционера'],
 bearing:[shiftNodePrefix+'bearing','Центральный пневматический выжимной'],
 b503:[shiftNodePrefix+'b503','B503 · ход выжимного'],
 b1:[shiftNodePrefix+'y900-b1','Y900 b1 · ход делителя'],
 b2:[shiftNodePrefix+'y900-b2','Y900 b2 · включение передачи'],
 b3:[shiftNodePrefix+'y900-b3','Y900 b3 · выбор ряда'],
 b501:[shiftNodePrefix+'b501','B501 · главный вал'],
 b502:[shiftNodePrefix+'b502','B502 · промежуточный вал'],
 b504:[shiftNodePrefix+'b504','B504 · ход группы диапазонов'],
 range:[shiftNodePrefix+'range-module','Модуль диапазонов именно 715.352'],
 y5:[y900AirPrefix+'y5','Y900 y5 · управление тормозом'],
 brake:[y900AirPrefix+'shaft-brake','Тормоз вала · поршень и пластины'],
} as const;
const y900AirLinks={
 slow:['pos','bearing','b503'],fast:['pos','bearing','b503'],
 splitter:['pos','b1'],gear:['pos','b2'],gate:['pos','b3'],range:['b504','range'],
 y5:['brake','b501','b502'],'shaft-brake':['y5','b501','b502'],sieve:['pos'],protection:['pos','bearing'],
} satisfies Record<string,readonly (keyof typeof y900AirTargets)[]>;
function ActrosY900AirReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(y900AirPrefix))return null;
 const suffix=material.id.slice(y900AirPrefix.length);
 if(!Object.prototype.hasOwnProperty.call(y900AirLinks,suffix))return null;
 return <section aria-label="Связанные ветви Y900" className="stack">
  {y900AirLinks[suffix as keyof typeof y900AirLinks].map(key=>{
   const [id,label]=y900AirTargets[key],href=techMaterialPath('master',id,'r1');
   return href?<a key={id} href={href} onClick={onOpen}>{label}</a>:null;
  })}
 </section>;
}

const tcmValvePrefix='actros-963-tcm-valve-';
const tcmValveBranches=[
 ['00',[['gear','y8 · выдвижение цилиндра передачи']]],
 ['01',[['splitter','y7 · делитель'],['gear','y8 · передача'],['gate','y10 · выбор ряда'],['range','y13 · диапазоны']]],
 ['02',[['splitter','y6 · делитель'],['gear','y9 · передача'],['range','y12 · диапазоны']]],
 ['03',[['y5','y5 · тормоз вала'],['gate','y11 · сверить исполнение и название цилиндра']]],
 ['04',[['slow','y1 и y2 · медленное сцепление']]],
 ['05',[['fast','y3 и y4 · быстрое сцепление']]],
] as const;
const tcmValveEvents=[['3','КЗ на плюс'],['4','КЗ на массу'],['5','Обрыв']] as const;
function ActrosTcmValveReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const shape=/^actros-963-tcm-valve-(0[0-5])f6e[345]$/.exec(material.id);
 const match=shape&&tcmValveBranches.find(([stem])=>stem===shape[1]);
 if(!match)return null;
 return <section aria-label="Ветви клапанов Y900" className="stack">
  {shape[1]!=='00'&&<p className="note">Общая ветвь; код не выбирает один клапан.</p>}
  {shape[1]==='03'&&<p className="note">Для y11 документы расходятся в названии цилиндра. Переход указан по обозначению y11, не по предполагаемому назначению.</p>}
  {match[1].map(([key,label])=><a key={key} href={techMaterialPath('master',y900AirPrefix+key,'r1')!} onClick={onOpen}>{label}</a>)}
 </section>;
}
function exactTcmValveCodes(material:Material){
 if(material.version!=='r1'||material.audience!=='master')return [];
 return tcmValveBranches.filter(([,nodes])=>nodes.some(([key])=>material.id===y900AirPrefix+key))
  .flatMap(([stem])=>tcmValveEvents.map(([tail,event])=>{
   const code=stem+'F6E'+tail;
   return {id:tcmValvePrefix+code.toLowerCase(),code,event,shared:stem!=='00'};
  }));
}

const singleTcmValves=[
 ['08','slow','y2'],['09','fast','y4'],['0A','slow','y1'],
 ['0B','fast','y3'],['0C','range','y13'],['0D','range','y12'],
 ['0E','splitter','y6'],['0F','splitter','y7'],['10','y5','y5'],
 ['11','gear','y8'],['12','gear','y9'],['13','gate','y10'],
 ['14','gate','y11','345'],['15','gear','y9','345'],['17','gate','y11','35'],['18','gate','y10','35'],
] as const;
function ActrosTcmSingleValveReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const shape=/^actros-963-tcm-valve-(0[89a-f]|1[0-578])f6e([345])$/.exec(material.id);
 const match=shape&&singleTcmValves.find(([stem,,,allowed])=>stem===shape[1].toUpperCase()&&(!allowed||allowed.includes(shape[2])));
 if(!match)return null;
 const [,family,valve]=match;
 const id=y900AirPrefix+family;
 const label={slow:'Y900 y1/y2 · плавное сцепление',fast:'Y900 y3/y4 · быстрое сцепление',range:'Y900 y12/y13 · группа диапазонов',
  splitter:'Y900 y6/y7 · делитель',y5:'Y900 y5 · тормоз вала',gear:'Y900 y8/y9 · цилиндр передачи',gate:'Y900 y10/y11 · выбор ряда'}[family];
 return <section aria-label="Связанный узел отдельного клапана Y900" className="stack">
  <p className="note">Код относится к {valve}, а не ко всей ветви.</p>
  <a href={techMaterialPath('master',id,'r1')!} onClick={onOpen}>{label}</a>
 </section>;
}
function exactTcmSingleValveCodes(material:Material){
 if(material.version!=='r1'||material.audience!=='master')return [];
 return singleTcmValves.filter(([,family])=>material.id===y900AirPrefix+family)
  .flatMap(([stem,,valve,allowed])=>tcmValveEvents.filter(([tail])=>!allowed||allowed.includes(tail)).map(([tail,event])=>{
   const code=stem+'F6E'+tail;
   return {id:tcmValvePrefix+code.toLowerCase(),code,event,valve};
  }));
}

const airFunctionPrefix='actros-963-air-';
const airFunctionTargets={
 b26:[airFunctionPrefix+'b26','B26 · датчик конденсата'],b97:[airFunctionPrefix+'b97','B97 · температурный сигнал'],
 v6:[airFunctionPrefix+'v6','V6 · запас для КПП'],lin10:[airFunctionPrefix+'lin10','LIN 10 · резервная связь'],
 diagnostics:[airFunctionPrefix+'diagnostics','A18 · штатная диагностика'],condensation:[airFunctionPrefix+'condensation','B4A · сообщение о конденсате'],
 regeneration:[airFunctionPrefix+'regeneration','Регенерация картриджа'],deceleration:[airFunctionPrefix+'deceleration','Фаза замедления'],
 fallback:[airFunctionPrefix+'fallback','Механический резерв'],isolation:[airFunctionPrefix+'isolation','Защита исправных контуров'],
 icuc:['mercedes-actros-mp4-cabin-interface-a1-icuc','A1 ICUC · приборка'],
 eapu:['mercedes-actros-mp4-eapu-variants','A18 · различие B1C/B1D/B1E'],
 y2:['mb-963-eapu-a18-y2','A18 y2 · карта только Haldex'],
 clutch:['actros-963-y900-air-slow','Y900 · пневматический контур сцепления'],
} as const;
const airFunctionLinks={
 b26:['condensation','diagnostics'],b97:['diagnostics','eapu'],v6:['clutch','isolation'],
 lin10:['icuc','diagnostics'],diagnostics:['eapu','lin10','b97'],
 condensation:['b26','icuc'],regeneration:['y2','isolation'],deceleration:['diagnostics','regeneration'],
 fallback:['lin10','isolation'],isolation:['regeneration','fallback'],
} satisfies Record<string,readonly (keyof typeof airFunctionTargets)[]>;
function ActrosEapuFunctionReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(airFunctionPrefix))return null;
 const suffix=material.id.slice(airFunctionPrefix.length);
 if(!Object.hasOwn(airFunctionLinks,suffix))return null;
 return <section aria-label="Связанные материалы EAPU" className="stack">
  {airFunctionLinks[suffix as keyof typeof airFunctionLinks].map(key=>{
   const [id,label]=airFunctionTargets[key];
   const href=techMaterialPath('master',id,'r1');
   return href?<a key={id} href={href} onClick={onOpen}>{label}</a>:null;
  })}
 </section>;
}

const rollBase='actros-963-roll-';
const rollPartBase='actros-963-clcs-part-';
function ActrosRollReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const valve=/^actros-963-clcs-part-y1[2-9]$/.test(material.id);
 const refs:readonly (readonly [string,string])[]=valve?
  [[rollBase+'inputs','A26 · сигналы для демпфирования'],[rollBase+'fallback','S1F · резервный режим']]:
  material.id===rollBase+'inputs'?
  [[rollPartBase+'b27','B27 · высота передней оси'],[rollPartBase+'y12','Y12 · пример клапана передней оси'],[rollBase+'fallback','S1F · резервный режим']]:
  material.id===rollBase+'fallback'?
  [[rollBase+'inputs','A26 · сигналы для демпфирования'],[rollPartBase+'y16','Y16 · пример клапана задней оси']]:[];
 if(!refs.length)return null;
 return <section aria-label="Связанные материалы S1F" className="stack">
  {refs.map(([id,text])=>{const href=techMaterialPath('master',id,'r1');return href?<a key={id} href={href} onClick={onOpen}>{text}</a>:null;})}
 </section>;
}

const espPrefix='actros-963-esp-';
const espRefs={
 wabco:[['esp-can','Отдельная связь CAN 6d'],['course','Сопоставление курса в EBS']],
 knorr:[['esp-can','Отдельная связь CAN 6d'],['course','Сопоставление курса в EBS']],
 sas:[['sas-variants','Исполнения B66'],['course','Использование угла в EBS']],
 'sas-variants':[['sas','Расположение B66']],
 'esp-can':[['wabco','Модуль Wabco A25'],['knorr','Модуль Knorr A25a'],['sas','B66 на отдельной CAN 3']],
 indicators:[['rollover','Логика снижения скорости'],['course','Сопоставление курса в EBS']],
 course:[['sas','Датчик угла B66'],['understeer','Пример: недоворот'],['oversteer','Пример: занос']],
 understeer:[['course','Исходные сигналы для EBS'],['indicators','Индикация на A1']],
 oversteer:[['course','Исходные сигналы для EBS'],['indicators','Индикация на A1']],
 rollover:[['esp-can','Связь ESP с EBS'],['indicators','Индикация на A1']],
} as const;
function ActrosEspReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(espPrefix))return null;
 const suffix=material.id.slice(espPrefix.length);
 if(!Object.prototype.hasOwnProperty.call(espRefs,suffix))return null;
 return <section aria-label="Связанные материалы ESP" className="stack">
  {espRefs[suffix as keyof typeof espRefs].map(([key,label])=>{
   const href=techMaterialPath('master',espPrefix+key,'r1');
   return href?<a key={key} href={href} onClick={onOpen}>{label}</a>:null;
  })}
 </section>;
}

const b3hNodePrefix='actros-963-b3h-node-';
const b3hTargets={
 a11:['mercedes-actros-mp4-b3h-a11-rcm','A11 · управление ретардером'],
 body:[b3hNodePrefix+'body','B3H · у выходного фланца'],
 manifolds:[b3hNodePrefix+'manifolds','Коллекторы подачи и возврата'],
 relief:[b3hNodePrefix+'relief','Клапан 4 · управление насосом'],
 'valve-block':[b3hNodePrefix+'valve-block','Блок клапанов 5'],
 actuator:[b3hNodePrefix+'actuator','Привод 6'],
 pump:[b3hNodePrefix+'pump','Насос возврата 11'],
 seal:[b3hNodePrefix+'seal','Уплотнение 14'],
 tray:[b3hNodePrefix+'tray','Лоток испарения 21'],
 shaft:[b3hNodePrefix+'shaft','Вал 15'],
 chamber:[b3hNodePrefix+'chamber','Рабочая камера 17/18'],
} as const;
const b3hLinks={
 body:['a11','manifolds','shaft'],manifolds:['body','seal'],relief:['pump','a11'],
 'valve-block':['actuator','chamber'],actuator:['valve-block','a11'],pump:['relief','shaft'],
 seal:['tray','manifolds'],tray:['seal','body'],shaft:['chamber','pump'],chamber:['shaft','valve-block'],
} satisfies Record<string,readonly (keyof typeof b3hTargets)[]>;
function ActrosB3hNodeReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(b3hNodePrefix))return null;
 const suffix=material.id.slice(b3hNodePrefix.length);
 if(!Object.prototype.hasOwnProperty.call(b3hLinks,suffix))return null;
 return <section aria-label="Связанные узлы ретардера B3H" className="stack">
  {b3hLinks[suffix as keyof typeof b3hLinks].map(key=>{
   const [id,label]=b3hTargets[key],href=techMaterialPath('master',id,'r1');
   return href?<a key={id} href={href} onClick={onOpen}>{label}</a>:null;
  })}
 </section>;
}

const b3hRcmPrefix='actros-963-b3h-rcm-';
const b3hRcmCodes=['410401','7F020A','B90B02','B90B04','B90B05','BB0B0C','BB0B0E',
  'C60B02','C60B03','C60B04','C60B0C','C70B0A','E90204','E90205','EC0B02','ED0B0A'] as const;
const b3hRcmAirId=b3hNodePrefix+'actuator';
const b3hRcmCpcId='mercedes-actros-mp4-powertrain-a3-cpc';
function ActrosB3hRcmReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(b3hRcmPrefix))return null;
 const code=material.id.slice(b3hRcmPrefix.length).toUpperCase();
 if(!b3hRcmCodes.some(x=>x===code))return null;
 const a11=techMaterialPath('master',b3hTargets.a11[0],'r1');
 const secondary=code==='410401'?[b3hRcmAirId,'Привод 6 · ориентир пневматической части']:
   code==='EC0B02'?[b3hRcmCpcId,'A3 CPC · источник сообщения']:null;
 const href=secondary&&techMaterialPath('master',secondary[0],'r1');
 return <section aria-label="Подтверждённые ориентиры RCM" className="stack">
  {a11&&<a href={a11} onClick={onOpen}>A11 · блок, зарегистрировавший код</a>}
  {secondary&&href&&<a href={href} onClick={onOpen}>{secondary[1]}</a>}
  {code.startsWith('B90')&&<p className="note">B907 указан в WIS; отождествление с B933 не подтверждено.</p>}
  {code.startsWith('E90')&&<p className="note">Точный внешний клапан по этому описанию не локализован. Не подставляем внутреннюю деталь №7.</p>}
 </section>;
}
function exactRcmCodes(material:Material){
 if(material.version!=='r1'||material.audience!=='master')return [];
 if(material.id===b3hRcmAirId)return [{id:b3hRcmPrefix+'410401',code:'410401'}];
 if(material.id===b3hRcmCpcId)return [{id:b3hRcmPrefix+'ec0b02',code:'EC0B02'}];
 if(material.id!==b3hTargets.a11[0])return [];
 return [...b3hRcmCodes.map(code=>({id:b3hRcmPrefix+code.toLowerCase(),code})),
  ...['A80000','A80001','BF000A','EC0B0A','EE0B0A'].map(code=>({id:'actros-963-control-dtc-rcm-'+code.toLowerCase(),code}))]
  .sort((a,b)=>a.code.localeCompare(b.code));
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
 ['a13',['01F0ED','02F0ED','03F0ED','04F0ED','05F0ED','0BF0E7','0EF0ED','1CF0E0','1DF0E1','30F0E2','31F0E2','32F0E2','33F0E2','34F0E2','35F0E2']],
 ['a901',['07F0E7','0CF0E7','0DF0E7']],
 ['combustion',['08F0E7','2EF0E7']],
 ['pump',['1EF0E6','1FF0E5']],
 ['fuel-m2',['20F0E6','21F0E5']],
 ['fan',['22F0E6','23F0E5','2CF0E7','2DF0E7']],
 ['a901e',['09F0E7','24F0E6','25F0E5']],
 ['a901b1',['06F0E7','26F0E6','27F0E5']],
 ['b2',['28F0E6','29F0E5']],
 ['b3',['0AF0E7','2AF0E6']],
] as const;
const ithCanSources=[
 ['mercedes-actros-mp4-hvac-a12b-panel','A12b · источник сообщения HVAC',['30F0E2','31F0E2','32F0E2','35F0E2']],
 ['mercedes-actros-mp4-cab-frame-a2-cgw','A2 · источник сообщения CGW',['33F0E2','34F0E2']],
] as const;
function ActrosIthNodeReference({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(ithDtcPrefix))return null;
 const code=material.id.slice(ithDtcPrefix.length).toUpperCase();
 const node=ithTargets.find(([,codes])=>codes.some(c=>c===code))?.[0];
 if(!node)return null;
 const [id,label]=waterHeaterTargets[node],href=techMaterialPath('master',id,'r1');
 const source=ithCanSources.find(([, ,codes])=>codes.some(c=>c===code));
 const sourceHref=source&&techMaterialPath('master',source[0],'r1');
 return href?<section aria-label="Узел ошибки ITH" className="stack">
  <a href={href} onClick={onOpen}>{label}</a>
  {source&&sourceHref&&<a href={sourceHref} onClick={onOpen}>{source[1]}</a>}
  {code==='0AF0E7'&&<p className="note">B3 — один из двух вариантов этой ошибки, не подтверждение поломки.</p>}
 </section>:null;
}
function exactIthCodes(material:Material){
 if(material.version!=='r1'||material.audience!=='master')return [];
 const primary=ithTargets.filter(([node])=>waterHeaterTargets[node][0]===material.id).flatMap(([,codes])=>codes);
 const secondary=ithCanSources.filter(([id])=>id===material.id).flatMap(([, ,codes])=>codes);
 return [...new Set([...primary,...secondary])].sort().map(code=>({code,id:ithDtcPrefix+code.toLowerCase()}));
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
  const indicatorGuide=isMaz5440SBrakePanel(figure.placementSketch);
  const familyIdentity=isFamilyIdentity(structure,figure);
  const choices=[
    ['overview','Обзор',true],
    ['location','Расположение',locationAvailable],
    ['diagram',familyIdentity?'Идентификация':indicatorGuide?'Памятка':'Схема',true],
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
    {section==='diagram'&&<>{familyIdentity?<p className="note">Справка для выбора семейства. Не заводская схема.</p>:indicatorGuide?<p className="note">Справочная нумерация индикаторов и клавиш, не схема проводки или расположения на плате.</p>:structure?.coverage.diagram==='functional'&&<p className="note">Функциональная карта. Трасса и распиновка не подтверждены.</p>}
      <TechMaterialFigure material={figure} zoomApprovedReference={hasApprovedIsuzuReference(material)} familyIdentity={familyIdentity}/></>}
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
  const tcmLinks=exactTcmLinks(material);
  const tcmValveLinks=exactTcmValveCodes(material);
  const rcmLinks=exactRcmCodes(material);
  const doorLinks=audience==='master'&&version==='r1'?actrosDoorDtcCodesForNode(id):[];
  const tcmSingleLinks=exactTcmSingleValveCodes(material);
  const hasExactLinks=exactLinks.length+hvacLinks.length+iacLinks.length+ithLinks.length+tcmLinks.length+tcmValveLinks.length+tcmSingleLinks.length+rcmLinks.length+doorLinks.length>0;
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
    {tcmLinks.length>0&&<section aria-label="Точные коды TCM A5">
      {tcmLinks[0].note&&<p className="note">{tcmLinks[0].note}</p>}
      <ul>{tcmLinks.map(row=><li key={row.id}><a href={techMaterialPath('master',row.id,'r1')!} onClick={onOpen}>TCM {row.code} · {row.event}</a></li>)}</ul>
    </section>}
    {tcmValveLinks.length>0&&<ul aria-label="Коды клапанов TCM Y900">
      {tcmValveLinks.map(row=><li key={row.id}><a href={techMaterialPath('master',row.id,'r1')!} onClick={onOpen}>
       TCM {row.code} · {row.event}{row.shared?' · общая ветвь':''}
      </a></li>)}
    </ul>}
    {tcmSingleLinks.length>0&&<ul aria-label="Коды отдельных клапанов Y900">
      {tcmSingleLinks.map(row=><li key={row.id}><a href={techMaterialPath('master',row.id,'r1')!} onClick={onOpen}>
       TCM {row.code} · {row.valve} · {row.event}
      </a></li>)}
    </ul>}
    {rcmLinks.length>0&&<ul aria-label="Точные коды RCM A11">
      {rcmLinks.map(row=><li key={row.id}><a href={techMaterialPath('master',row.id,'r1')!} onClick={onOpen}>RCM {row.code}</a></li>)}
    </ul>}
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
        {c.detail&&<TechBaseRepairDetail detail={c.detail}/>}
      </details>)}
  </div>;
}

const cpcPedalBase='actros-963-cpc-b44-';
const cpcPedalCodes='0bf0e3 0bf0e4 0df0e3 0df0e4 2e0207 3f0a08 5b0002 5b0007 5b0008 5b000c 5b000d afffec b0ffee'.split(' ');
function ActrosCpcPedalReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master'||!material.id.startsWith(cpcPedalBase))return null;
 const suffix=material.id.slice(cpcPedalBase.length);
 if(suffix==='node')return <details className="stack"><summary>Коды A3 CPC, связанные с B44</summary><ul>{cpcPedalCodes.map(code=><li key={code}><a href={techMaterialPath('master',cpcPedalBase+code,'r1')} onClick={onOpen}>{code.toUpperCase()}</a></li>)}</ul></details>;
 if(!cpcPedalCodes.includes(suffix))return null;
 return <section aria-label="Связанный узел B44"><a href={techMaterialPath('master',cpcPedalBase+'node','r1')} onClick={onOpen}>B44 · педаль акселератора</a></section>;
}

const tcmSensorStem='actros-963-tcm-sensor-';
const tcmSensorGroups={
 'y900-b1':['10f5e2','10f5e5'],
 'y900-b2':['0df5e2','0df5e5'],
 'y900-b3':['0cf5e2','0cf5e5'],
 b503:['0ef5e2','0ef5e5','13f5e2','13f5e5'],
 b504:['0ff5e2','0ff5e3','0ff5e4','0ff5e5'],
} as const satisfies Record<string,readonly string[]>;
function ActrosTcmSensorReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const matches=Object.entries(tcmSensorGroups) as [string,readonly string[]][];
 const group=matches.find(([node])=>material.id===shiftNodePrefix+node);
 if(group)return <details className="stack"><summary>Коды A5 по этому датчику</summary><ul>
  {group[1].map(code=><li key={code}><a href={techMaterialPath('master',tcmSensorStem+code,'r1')} onClick={onOpen}>TCM {code.toUpperCase()}</a></li>)}
 </ul></details>;
 const related=material.id.startsWith(tcmSensorStem)&&matches.find(([,codes])=>codes.includes(material.id.slice(tcmSensorStem.length)));
 return related?<section aria-label="Связанный датчик PowerShift"><a href={techMaterialPath('master',shiftNodePrefix+related[0],'r1')} onClick={onOpen}>Открыть карточку датчика {related[0].toUpperCase()}</a></section>:null;
}

function MazHvacDisplayReferences({material,onOpen}:{material:Material;onOpen?:MouseEventHandler<HTMLAnchorElement>}){
 if(material.version!=='r1'||material.audience!=='master')return null;
 const id=material.id;
 const controller=id==='maz-5440-s-hvac-controller', heater=id==='maz-5440-s-hvac-liquid-heater';
 if(controller||heater){
  const cards:readonly (readonly [string,string])[]=controller?
   [['er01','Er01 · вентилятор'],['er02','Er02 · клапан'],['er03','Er03 · электромуфта'],['er04','Er04 · обдув стекла'],
    ['er05','Er05 · обдув ног'],['er06','Er06 · рециркуляция'],['er07','Er07 · датчик температуры'],['offline','==== · нет связи']]:
   [['timer-a','Таймер A'],['regulator-b','Регулятор B']];
  return <details className="stack"><summary>{controller?'Показания дисплея СУМ':'Органы управления подогревателем'}</summary>
   <ul aria-label="Связанные карточки МАЗ">{cards.map(([key,title])=><li key={key}>
    <a href={techMaterialPath('master','maz-5440-s-panel-'+key,'r1')} onClick={onOpen}>{title}</a>
   </li>)}</ul></details>;
 }
 if(!/^maz-5440-s-panel-(?:er0[1-7]|offline|timer-a|regulator-b)$/.test(id))return null;
 const suffix=id.slice('maz-5440-s-panel-'.length),roof=suffix==='timer-a'||suffix==='regulator-b';
 const target=roof?['liquid-heater','Независимый жидкостный подогреватель']:['controller','Пульт системы управления микроклиматом'];
 const node=suffix==='er04'?['windscreen','Обдув ветрового стекла']:suffix==='er05'?['foot-air','Воздуховоды к ногам']:suffix==='er06'?['recirculation','Заслонка свежего воздуха и режим рециркуляции']:null;
 return <section aria-label="Связанные материалы МАЗ" className="stack">
  {[target,...(node?[node]:[])].map(([key,title])=><a key={key} href={techMaterialPath('master','maz-5440-s-hvac-'+key,'r1')} onClick={onOpen}>{title}</a>)}
 </section>;
}
