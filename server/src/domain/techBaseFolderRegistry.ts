import {CHINESE_REFERENCE_VARIANTS} from './techbaseChineseFamilyReference.ts';
import {VALDAI_REFERENCE_VARIANTS} from './techbaseValdaiReference.ts';
import {GAZELLE_NEXT_CARGO_MODEL} from './techbaseGazelleNextCargo.ts';
import {SCANIA_BB_VARIANTS,SCANIA_BB_BLOCK_SCOPES} from './techbaseScaniaBodybuilder.ts';
import {FOTON_AUMARK_RU_VARIANTS,FOTON_AUMARK_RU_BLOCK_SCOPES} from './techbaseFotonAumarkRu.ts';
import type {TechDocument} from './techbase.ts';
import {SITRAK_RU_VARIANTS,SITRAK_RU_BLOCK_SCOPES} from './techbaseSitrakRu.ts';
import {URAL_NEXT_6X4_VARIANTS,URAL_NEXT_6X4_BLOCK_SCOPES} from './techbaseUralNext6x4.ts';
import {SHACMAN_RU_VARIANTS,SHACMAN_RU_BLOCK_SCOPES} from './techbaseShacmanRu.ts';
import {KAMAZ_K5_VARIANTS,kamazK5VariantAliases} from './techbaseKamazK5.ts';
import {HINO_RU_VARIANTS,HINO_RU_BLOCK_SCOPES} from './techbaseHinoRu.ts';

export const TECH_FOLDER_REVISION='r1';
type Label={id:string;label:string};
type Series=Label&{catalogLabels:readonly string[]};
type Brand=Label&{kind:'truck'|'trailer';catalogLabels:readonly string[];series:readonly Series[]};
type Block=Label&{subtypes:readonly Label[];sourceBlockIds?:readonly string[]};
type System=Label&{catalogLabels:readonly string[];blocks:readonly Block[]};
export type TechFolderAddress={brand:string;series:string;system:string;block:string;subtype:string};
const series=(id:string,label:string,...aliases:string[]):Series=>({id,label,catalogLabels:[label,...aliases]});
const truck=(id:string,label:string,series:readonly Series[],...aliases:string[]):Brand=>({id,label,kind:'truck',catalogLabels:[label,...aliases],series});
const trailer=(id:string,label:string,series:readonly Series[]):Brand=>({id,label,kind:'trailer',catalogLabels:[label],series});

function mazVariants(family:'5'|'9',suffixes:string[]){
 return suffixes.map(suffix=>{
  const label='5440С'+family+'-'+suffix;
  return series('5440c'+family+'-'+suffix,label,'МАЗ-'+label,label.replace('С','C'));
 });
}

// Navigation inventory, not a claim that every unit or option is installed.
// Separate series stay separate even if an old document has a generic family name.
const brands:readonly Brand[]=[
 truck('gaz','ГАЗ',[series('gazelle-next-platform-isf28',GAZELLE_NEXT_CARGO_MODEL),...VALDAI_REFERENCE_VARIANTS.map(v=>series(v.key,v.label,v.alias))]),
 ...(['dongfeng','jac','faw'] as const).map(brand=>truck(brand,CHINESE_REFERENCE_VARIANTS.find(v=>v.brand===brand)!.make,CHINESE_REFERENCE_VARIANTS.filter(v=>v.brand===brand).map(v=>series(v.key,v.label,v.alias)))),
 truck('scania','Scania',[series('p','P'),series('g','G'),series('r','R'),series('r420','R420','R 420'),series('r-euro6-2024','R Euro 6 2024+'),series('p420','P420','P 420'),series('s','S'),series('l','L'),series('four','4 Series','4-series'),series('124','124'),...SCANIA_BB_VARIANTS.map(v=>series(v.key,v.label))],'Скания'),
 truck('volvo','Volvo',[series('fh','FH'),series('fh3','FH3','FH 3'),series('fh4','FH4','FH 4','FH (4)','Volvo FH4'),series('fm','FM'),series('fmx','FMX'),series('fe','FE'),series('fl','FL'),series('vnl','VNL')],'Вольво','Volvo Trucks'),
 truck('mercedes','Mercedes-Benz',[series('actros','Actros'),series('actros-mp2','Actros MP2'),series('actros-mp3','Actros MP3','Actros 3'),series('actros-mp4','Actros MP4'),series('actros-mp5','Actros MP5','Actros 5'),series('arocs','Arocs'),series('antos','Antos'),series('atego','Atego'),series('axor','Axor'),series('econic','Econic')],'Мерседес','Mercedes-Benz Trucks'),
 truck('maz','МАЗ',[series('5440','5440','МАЗ-5440'),series('5440c5','5440С5','МАЗ-5440С5','5440C5'),
  ...mazVariants('5',['8520-000','8520-002','8520-030','8520-031','8580-000','8580-002','8580-030','8580-031']),
  series('5440c9','5440С9','МАЗ-5440С9','5440C9'),
  ...mazVariants('9',['520-030','520-031','520-032','570-030','570-031','570-032']),series('5440b9','5440В9','МАЗ-5440В9'),series('5440v9','5440V9','МАЗ-5440V9'),series('6430','6430','МАЗ-6430'),series('6312','6312','МАЗ-6312')],'MAZ'),
 truck('ford','Ford Trucks',[series('fmax','F-MAX'),series('fline','F-LINE'),series('cargo','Cargo')],'Ford','Форд'),
 truck('renault','Renault Trucks',[series('t','T'),series('t-high','T High'),series('c','C'),series('k','K'),series('d','D'),series('premium','Premium'),series('magnum','Magnum'),series('kerax','Kerax'),series('midlum','Midlum')],'Renault','Рено'),
 truck('man','MAN',[series('tgx','TGX'),series('tgs','TGS'),series('tgm','TGM'),series('tgl','TGL'),series('tga','TGA')],'МАН'),
 truck('daf','DAF',[series('xf','XF'),series('xd','XD'),series('xg','XG'),series('xg-plus','XG+'),series('cf','CF'),series('lf','LF')],'ДАФ'),
 truck('iveco','Iveco',[series('stralis','Stralis'),series('stralis-eu6','Stralis Euro VI'),series('eurocargo','Eurocargo'),series('eurocargo-eu6','Eurocargo Euro VI'),series('s-way','S-Way'),series('trakker','Trakker')],'Ивеко'),
 truck('kamaz','КАМАЗ',[series('5490','5490','КАМАЗ-5490'),series('54901','54901','КАМАЗ-54901'),series('54902','54902','КАМАЗ-54902'),series('65659','65659','КАМАЗ-65659'),series('6595','6595','КАМАЗ-6595'),
  ...KAMAZ_K5_VARIANTS.map(v=>series(v.key,v.label,...kamazK5VariantAliases(v.label))),
  series('65115','65115','КАМАЗ-65115'),series('43118','43118','КАМАЗ-43118'),series('6520','6520','КАМАЗ-6520')],'KAMAZ'),
 truck('isuzu','Isuzu',[series('n','N series','N-Series'),series('f','F series','F-Series'),series('c-e','C/E series')]),
 truck('hino','Hino',[series('300','300'),series('500','500'),series('700','700'),...HINO_RU_VARIANTS.map(v=>series(v.key,v.label))]),
 truck('fuso','Fuso',[series('canter','Canter'),series('fighter','Fighter'),series('super-great','Super Great')],'Mitsubishi Fuso'),
 truck('shacman','Shacman',[series('f2000','F2000'),series('f3000','F3000'),series('x3000','X3000'),series('x5000','X5000'),series('x6000','X6000'),series('l3000','L3000'),...SHACMAN_RU_VARIANTS.map(v=>series(v.key,v.label))],'SHACMAN'),
 truck('ural','УРАЛ',URAL_NEXT_6X4_VARIANTS.map(v=>series(v.key,v.label,'УРАЛ-'+v.label,'Урал '+v.label)),'Ural'),
 truck('foton','Foton',FOTON_AUMARK_RU_VARIANTS.map(v=>series(v.key,v.label)),'Фотон'),
 truck('sitrak','Sitrak',[series('c7h','C7H'),series('c9h','C9H'),...SITRAK_RU_VARIANTS.map(v=>series(v.key,v.label))]),
 trailer('krone','KRONE',[series('load-carrier','Load Carrier'),series('cool-liner','Cool Liner'),series('profi-liner','Profi Liner')]),
 trailer('schmitz','Schmitz Cargobull',[series('s-ko','S.KO'),series('s-cs','S.CS'),series('s-ki','S.KI')]),
 trailer('kogel','Kögel',[series('cargo','Cargo'),series('cool','Cool')]),
 trailer('wielton','Wielton',[series('ns','NS'),series('nw','NW')]),
];
const l=(id:string,label:string):Label=>({id,label});
const block=(id:string,label:string,sourceBlockIds:readonly string[]=[],subtypes:readonly Label[]=[]):Block=>({id,label,sourceBlockIds,
 subtypes:[l('general','Материалы блока'),...subtypes]});
const controls=[l('controllers','Контроллеры'),l('sensors','Датчики'),l('actuators','Исполнительные механизмы')];
const climateUnits=[
 {source:'actros-body-dtc-hvac',ecu:'A12b',folder:l('hvac-a12b','A12b · HVAC')},
 {source:'actros-ith-dtc',ecu:'A13',folder:l('ith-a13','A13 · ITH')},
 {source:'actros-iac-dtc',ecu:'A14',folder:l('iac-a14','A14 · IAC')}
] as const;
const systems:readonly System[]=[
 {id:'engine',label:'Двигатель',catalogLabels:['Двигатель','Управление двигателем','Система управления двигателем','Двигатель и топливная система'],blocks:[
  block('control','Управление двигателем',['foton-aumark-ru-engine-*','sitrak-ru-engine-*','ural-next6x4-engine-*','shacman-ru-engine-*','om471-sensors','maz-5440v9-yamz651-edc7-control','maz-5440v9-yamz651-edc7-sensors','maz-5440v9-yamz651-edc7-actuators','hino-ru-engine-*'],controls),block('egr','Рециркуляция отработавших газов',['om471-thermal-egr']),block('edc-panel','Панель ЭСУ и БДИ',['maz-5440v9-edc7-panel-*']),block('fuel','Топливная аппаратура',['foton-aumark-ru-fuel-*','sitrak-ru-fuel-*','maz-5440v9-yamz651-edc7-fuel','hino-ru-fuel-*'],[l('injection','Впрыск'),l('pressure','Контроль давления')]),block('cooling','Охлаждение и смазка',['om471-thermal-pump','om471-thermal-fan','om471-thermal-separator','om471-thermal-sump','om471-thermal-module'])]},
 {id:'transmission',label:'Трансмиссия',catalogLabels:['Трансмиссия','КПП','Коробка передач','PowerShift','PowerShift 3'],blocks:[
  block('tcm','Управление КПП и TCM',['actros-tcm-*','actros-y900-*','actros-963-tcm-*','actros-shift-nodes-*'],controls),block('gearbox','Коробка передач и привод',['foton-aumark-ru-gearbox-*','sitrak-ru-gearbox-*','shacman-ru-gearbox-*','maz-fastgear-*','hino-ru-gearbox-*']),block('clutch','Сцепление',['foton-aumark-ru-clutch-*','shacman-ru-clutch-*']),block('retarder','Ретардер и интардер',['actros-963-control-dtc-rcm','actros-b3h-nodes-*','actros-b3h-rcm-*'])]},
 {id:'brakes',label:'Тормоза',catalogLabels:['Тормоза','Тормозная система','Пневматические тормоза','Электронная тормозная система','ABS/EBS'],blocks:[
  block('abs-ebs','ABS и EBS',['foton-aumark-ru-brakes-*','sitrak-ru-brakes-*','ural-next6x4-brakes-*','shacman-ru-brakes-*','actros963-ebs-components-ecu','actros963-ebs-components-request','actros963-ebs-components-wear','actros963-ebs-components-valves','maz-5440-s-abs','maz-5440-s-brake-view-abs','maz-5440-s-brake-view-asr','hino-ru-brakes-*'],controls),block('air','Подготовка воздуха',['actros-963-haldex-a18','actros-963-air-nodes','actros-963-air-exchange','actros-963-air-operation']),block('esp','Стабилизация ESP',['actros-963-esp-*']),block('parking','Стояночный тормоз',['foton-aumark-ru-parking-*','sitrak-ru-parking-*','actros963-ebs-components-parking']),block('trailer','Тормоза прицепа и интерфейс',['actros963-ebs-components-trailer','maz-5440-s-brake-view-trailer'])]},
 {id:'suspension',label:'Подвеска и рулевое',catalogLabels:['Подвеска','Пневмоподвеска','Рулевое управление'],blocks:[
  block('level','Управление уровнем и ECAS',['maz-5440-air-*','actros-clcs-*','actros-963-control-dtc-clcs','actros-963-roll-logic'],controls),block('steering','Рулевое управление',['actros-963-asa-*']),block('tpm','Контроль давления в шинах',['sitrak-ru-tpms-*','actros-driving-tpm-main','actros-driving-tpm-ant']),block('axles','Оси и датчики',['foton-aumark-ru-axes-*','foton-aumark-ru-suspension-*','sitrak-ru-axes-*','sitrak-ru-suspension-*','shacman-ru-axles-*','hino-ru-suspension-*'])]},
 {id:'electric',label:'Электрика и питание',catalogLabels:['Электрика','Электрооборудование','Электропитание','Наружное освещение','АКБ и выключатель питания','Питание кабины','Предохранители кабины и освещения'],blocks:[
  block('battery','АКБ и выключатель питания',['ural-next6x4-battery-*','shacman-ru-battery-*','maz-5440-s-battery-tray','maz-5440-s-battery-wall','maz-5440-s-battery-dash','maz-5440-s-battery-signal','maz-5440-s-battery-timeline','renault-t-batteries'],[l('battery','Батареи'),l('switch','Выключатели')]),
  block('fuses','Предохранители и реле',['ural-next6x4-fuses-*','actros-gm','actros-963-fuses-*','actros-relay-*','maz-5440-s-lower-carrier','maz-5440-s-electronic-carrier'],[l('small','Малый блок'),l('main','Большой блок')]),
  block('lighting','Свет и сигнализация',['foton-aumark-ru-lighting-*','maz-5440-s-lamps-front','maz-5440-s-lamps-rear','maz-5440-s-lamps-side','maz-5440-s-lamps-fog', 'maz-5440-s-lamps-coupling','actros-sca-front-*','renault-t-cab','renault-t-rear-cab','actros-body-dtc-sch'],[l('interior','Свет в кабине'),l('front','Передние фонари'),l('rear','Задние фонари'),l('work-lights','Рабочие фонари надстройки'),l('warning-lights','Дополнительный свет и маяки')]),
  block('acoustic','Звуковые сигналы',['actros-cab-visibility-horn']),
  block('trailer-connectors','Розетки и разъёмы прицепа',['renault-t-sockets','iveco-stralis-euro6-trailer']),
  block('modules','Блоки кабины и рамы',['sitrak-ru-wire-*','ural-next6x4-modules-*','ural-next6x4-aux-*','iveco-stralis-euro6-modules','iveco-eurocargo-euro6-modules','maz-5440-s-cab-power-center'],[l('bm','BM'),l('fm','FM'),l('hm','HM'),l('sca','A7 · SCA'),l('sch','A8 · SCH')]),block('cab-power','Питание кабины',['maz-5440-s-cab-power-cab','maz-5440-s-cab-power-frame','maz-5440-s-cab-power-dash','maz-5440-s-cab-power-converter']),block('starting','Стартер и генератор',['foton-aumark-ru-electric-*','ural-next6x4-starting-*','shacman-ru-electric-*','actros-963-start-charge-*','hino-ru-electric-*'])]},
 {id:'network',label:'Связь, CAN и приборы',catalogLabels:['CAN','Сети связи','Приборная панель','Комбинация приборов','Управление автомобилем'],blocks:[
  block('gateway','Шлюз и сети связи',['actros-963-cab-dtc-cgw','actros-cgw-network-*']),block('cpc','Координатор силовой линии CPC',['actros-963-cpc-*']),block('adas','Системы помощи водителю',['sitrak-ru-adas-*','actros-963-adas-*']),
  block('panels','Панели управления и оборудование кабины',['maz-5440-s-cab-power-roof','maz-5440-s-cab-power-radio']),block('cluster','Комбинация приборов',['ural-next6x4-cluster-*','actros-963-cab-dtc-icuc','maz-5440-s-brake-display','actros-driving-speed-main']),block('interfaces','Диагностические разъёмы и интерфейсы',['actros-963-connect-*']),block('sid','Камеры и дисплей SID')]},
 {id:'exhaust',label:'Доочистка выхлопа',catalogLabels:['Доочистка выхлопа','Доочистка выхлопных газов','SCR / AdBlue'],blocks:[
  block('scr','SCR и AdBlue',['foton-aumark-ru-scr-*','ural-next6x4-scr-*','om471-m5z-adblue','om471-m5z-eatu','def-dcu','hino-ru-scr-*'],controls),block('aftertreatment-control','Управление нейтрализацией'),block('dpf','DPF и регенерация',['hino-ru-dpf-*']),block('nox','Датчики NOx и температуры')]},
 {id:'body',label:'Кабина и кузов',catalogLabels:['Кабина','Кузов','Климат','Отопление и вентиляция','Климатическая установка'],blocks:[
  block('climate','Отопление и климат',['sitrak-ru-climate-*','volvo-fh4-climate-*','maz-5440-s-hvac-*','actros-climate-*','actros-water-heater-*',...climateUnits.map(u=>u.source),'renault-t-climate'],climateUnits.map(u=>u.folder)),block('cab','Двери, стеклоочистители и кабина',['foton-aumark-ru-cab-*','volvo-fh4-door-*','volvo-fh4-wiper-*','volvo-fh4-comfort-*','volvo-fh4-ka','maz-5440-s-cabvis-*','actros-door-dtc-*','actros-963-cab-doors-*','actros-cab-visibility-wiper'],[l('door-a16','A16 · дверь водителя'),l('door-a17','A17 · дверь пассажира')]),block('body-builder','Подключение надстройки',['scania-bb-*','volvo-fh4-na','volvo-fh4-nb','ford-fmax-zone-*','iveco-eurocargo-euro6-body','iveco-stralis-euro6-body','renault-t-bulkhead','renault-t-harness','renault-t-dashboard'])]},
 {id:'chassis',label:'Шасси и сцепка',catalogLabels:['Шасси','Сцепка','Седельно-сцепное устройство'],blocks:[
  block('frame','Рама и навесные узлы',['foton-aumark-ru-frame-*','maz-c5-chassis','maz-c9-chassis','maz-5440-s-front-service-*']),block('fifth-wheel','Седло и сцепка',['maz-5440-s-fifthwheel-*','renault-t-fifth']),block('coupling','Сцепные устройства',['renault-t-coupling']),block('lubrication','Централизованная смазка',['volvo-fh4-la']),block('aux','Вспомогательные агрегаты')]},
 {id:'maintenance',label:'Обслуживание и эксплуатация',catalogLabels:['Эксплуатация','Обслуживание','ТО'],blocks:[block('general','Общие процедуры'),block('inspection','Проверки и интервалы',['foton-aumark-ru-inspection-*'])]},
];
export const techFolderChannels=[l('codes','Коды ошибок'),l('diagrams','Схемы и иллюстрации'),l('checks','Проверки и ремонт'),l('parts','Артикулы'),l('guides','Эксплуатация и ТО')] as const;
type Channel=typeof techFolderChannels[number]['id'];
// Named entries only for documented candidate families, not assigned equipment.
const knownBlockLabels:readonly {brand:string;series:string;system:string;block:string;label:string}[]=[
 {brand:'scania',series:'r420',system:'transmission',block:'tcm',label:'GMS · управление КПП'},
 {brand:'scania',series:'r420',system:'brakes',block:'abs-ebs',label:'BMS ABS · управление тормозами'},
 {brand:'scania',series:'r420',system:'network',block:'gateway',label:'COO · координатор'},
 {brand:'scania',series:'p420',system:'transmission',block:'tcm',label:'GMS · управление КПП'},
 {brand:'scania',series:'r-euro6-2024',system:'brakes',block:'abs-ebs',label:'BMS EBS · управление тормозами'},
 {brand:'scania',series:'124',system:'network',block:'gateway',label:'COO · координатор'},
];
const normalize=(value:string)=>value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
const matches=(list:readonly string[],label:string)=>list.some(v=>normalize(v)===normalize(label));
type Entry=Pick<TechDocument,'id'|'kind'|'vehicleMake'|'models'|'system'|'type'|'applicability'|'modelYearFrom'|'modelYearTo'|'materialStructure'|'materialDiagnosticKey'|'catalogDesignation'> & {illustratedRef?:{id:string;version:string};catalogFolder?:TechFolderAddress};
const codeChannel=(d:Entry):Channel=>d.materialDiagnosticKey?'codes':d.type==='wiring'?'diagrams':d.type==='parts'?'parts':d.type==='operation'||d.type==='maintenance'?'guides':'checks';
const addressKey=(a:TechFolderAddress)=>[a.brand,a.series,a.system,a.block,a.subtype].join('/');
function declaredPlacement(doc:Entry,ref:{id:string;version:string}){
 const address=doc.catalogFolder!;
 const brand=brands.find(b=>b.id===address.brand&&b.kind===doc.kind&&!!doc.vehicleMake&&matches(b.catalogLabels,doc.vehicleMake));
 const model=brand?.series.find(m=>m.id===address.series&&doc.models.some(label=>matches(m.catalogLabels,label)));
 const system=systems.find(s=>s.id===address.system);
 const block=system?.blocks.find(b=>b.id===address.block);
 if(!model||!block?.subtypes.some(v=>v.id===address.subtype))return [];
 const {series,system:systemId,block:blockId,subtype}=address;
 return [{brand:address.brand,series,system:systemId,block:blockId,subtype,ref:{id:ref.id,version:ref.version},channel:codeChannel(doc),yearFrom:doc.modelYearFrom,yearTo:doc.modelYearTo}];
}
// Old r1 records without block metadata. Only exact published identities,
// never a guess based on a title, a DTC number or part of a filename.
const legacy=new Map<string,TechFolderAddress>();
function actros(generation:'mp3'|'mp4',system:string,block:string,ids:string[],subtype='general'){
 for(const id of ids){
  const key='mercedes-actros-'+generation+'-'+id;
  if(legacy.has(key))throw Error('Повтор адреса '+key);
  legacy.set(key,{brand:'mercedes',series:'actros-'+generation,system,block,subtype});
 }
}
for(const id of ['bm','fm','hm'])actros('mp3','electric','modules',[id],id);
actros('mp3','body','body-builder',['psm','x7']);
actros('mp3','electric','battery',['battery-return']);
actros('mp4','network','cluster',['cabin-interface-a1-icuc']);
actros('mp4','network','panels',['cabin-interface-a43-msf','cabin-interface-a48-a49-roof']);
actros('mp4','electric','lighting',['exterior-lighting-headlamps','exterior-lighting-fog-drl'],'front');
actros('mp4','electric','lighting',['exterior-lighting-rear-lamp-units'],'rear');
actros('mp4','electric','lighting',['exterior-lighting-side-markers']);
actros('mp4','body','climate',['hvac-a12b-panel','hvac-b929-evaporator']);
actros('mp4','transmission','retarder',['b3h-a11-rcm']);
actros('mp4','network','gateway',['cab-frame-a2-cgw']);
actros('mp4','electric','modules',['cab-frame-a7-sca'],'sca');
actros('mp4','electric','modules',['cab-frame-a8-sch'],'sch');
actros('mp4','suspension','level',['air-suspension-a26-clcs'],'controllers');
actros('mp4','suspension','level',['air-suspension-b19-front-pressure','air-suspension-b20-b21-drive-pressure','air-suspension-b24-b25-drive-height'],'sensors');
actros('mp4','brakes','air',['eapu-variants','eapu-b1d-knorr-location']);
actros('mp4','transmission','tcm',['powershift-a5-tcm'],'controllers');
actros('mp4','transmission','tcm',['powershift-y900-positioner'],'actuators');
actros('mp4','transmission','tcm',['powershift-b505-oil-temperature'],'sensors');
actros('mp4','brakes','abs-ebs',['ebs-front-wheel-speed','ebs-rear-wheel-speed'],'sensors');
actros('mp4','brakes','abs-ebs',['ebs-front-axle-modulator','ebs-rear-axle-modulator'],'actuators');
actros('mp4','network','cpc',['powertrain-a3-cpc']);
actros('mp4','engine','control',['powertrain-a4-mcm'],'controllers');
actros('mp4','exhaust','aftertreatment-control',['powertrain-a60-euro6','powertrain-a60-euro5-eev']);

// Bind automatic source rules to their own vehicle family. A new source
// needs an explicit scope even when its label is shared by several makes.
function scopeMatches(block:string,brand:string,model:string){
 if(block.startsWith('scania-bb-'))return brand==='scania'&&SCANIA_BB_BLOCK_SCOPES.get(block)?.has(model)===true;
 if(block.startsWith('foton-aumark-ru-'))return brand==='foton'&&FOTON_AUMARK_RU_BLOCK_SCOPES.get(block)?.has(model)===true;
 if(block.startsWith('sitrak-ru-'))return brand==='sitrak'&&SITRAK_RU_BLOCK_SCOPES.get(block)?.has(model)===true;
 if(block.startsWith('ural-next6x4-'))return brand==='ural'&&URAL_NEXT_6X4_BLOCK_SCOPES.get(block)?.has(model)===true;
 if(block.startsWith('shacman-ru-'))return brand==='shacman'&&SHACMAN_RU_BLOCK_SCOPES.get(block)?.has(model)===true;
 if(block.startsWith('hino-ru-'))return brand==='hino'&&HINO_RU_BLOCK_SCOPES.get(block)?.has(model)===true;
 if(/^(actros963|actros|om471)-/.test(block))return brand==='mercedes'&&model==='actros-mp4';
 if(block.startsWith('volvo-fh4-'))return brand==='volvo'&&model==='fh4';
 if(block.startsWith('renault-t-'))return brand==='renault'&&(model==='t'||model==='t-high');
 if(block.startsWith('iveco-'))return brand==='iveco'&&model===(block.startsWith('iveco-stralis-')?'stralis-eu6':'eurocargo-eu6');
 if(block.startsWith('ford-fmax-'))return brand==='ford'&&model==='fmax';
 if(block==='def-dcu')return brand==='isuzu'&&model==='n';
 if(brand!=='maz')return false;
 if(block.startsWith('maz-5440v9-'))return model==='5440b9';
 if(block.startsWith('maz-c5-')||block.startsWith('maz-fastgear-9js135ta'))return /^5440c5(-|$)/.test(model);
 if(block.startsWith('maz-c9-')||block.startsWith('maz-fastgear-16js200ta'))return /^5440c9(-|$)/.test(model);
 return block.startsWith('maz-')&&/^5440c[59](-|$)/.test(model);
}
export function placeTechFolderEntry(doc:Entry){
 const ref=doc.illustratedRef;
 if(!ref||ref.id!==doc.id||!/^r[1-9]\d{0,5}$/.test(ref.version)||doc.applicability!=='model'||!doc.vehicleMake)return [];
 if(!/^[a-z0-9][a-z0-9-]{0,95}$/.test(doc.id)||
    [doc.modelYearFrom,doc.modelYearTo].some(y=>y!==undefined&&(!Number.isInteger(y)||y<1900||y>2100))||
    (doc.modelYearFrom!==undefined&&doc.modelYearTo!==undefined&&doc.modelYearFrom>doc.modelYearTo))return [];
 if(doc.materialStructure&&doc.materialStructure.version!==ref.version)return [];
 const source=doc.materialStructure?.block.id;
 const ecu=doc.materialDiagnosticKey?.ecu;
 const unit=climateUnits.find(u=>u.source===source);
 // Both directions matter: a conflicting explicit address cannot override the source.
 if(unit&&ecu&&unit.ecu!==ecu)return [];
 if(!unit&&climateUnits.some(u=>u.ecu===ecu))return [];
 if(doc.catalogFolder&&climateUnits.some(u=>u.folder.id===doc.catalogFolder?.subtype)&&
    doc.catalogFolder.subtype!==unit?.folder.id)return [];
 if(ecu){
  const door=source?.startsWith('actros-door-dtc-a16-')?'A16':source?.startsWith('actros-door-dtc-a17-')?'A17':undefined;
  if((door||ecu==='A16'||ecu==='A17')&&door!==ecu)return [];
 }
 const pinned=ref.version==='r1'?legacy.get(doc.id):undefined;
 if(pinned&&doc.catalogFolder&&addressKey(pinned)!==addressKey(doc.catalogFolder))return [];
 if(pinned)return declaredPlacement({...doc,catalogFolder:pinned},ref);
 const brand=brands.find(b=>b.kind===doc.kind&&matches(b.catalogLabels,doc.vehicleMake!));
 const blockId=doc.materialStructure?.version===ref.version?doc.materialStructure.block.id:null;
 const byBlock=blockId?systems.flatMap(system=>system.blocks.filter(block=>block.sourceBlockIds?.some(
  id=>id.endsWith('*')?blockId.startsWith(id.slice(0,-1)):blockId===id)).map(block=>({system,block}))):[];
 const systemByName=systems.find(s=>matches(s.catalogLabels,doc.system));
 const fuseBlock=systemByName?.id==='electric'&&doc.catalogDesignation?systemByName.blocks.find(b=>b.id==='fuses'):null;
 if(!brand||byBlock.length>1)return [];
 const special:Readonly<Record<string,string>>={'renault-t-cab':'interior','renault-t-rear-cab':'work-lights',
  'actros-body-dtc-sch':'rear','maz-5440-s-lamps-front':'front','maz-5440-s-lamps-rear':'rear',
  'maz-5440-s-battery-tray':'battery','maz-5440-s-battery-wall':'switch'};
 const knownSubtype=unit?unit.folder.id:blockId?.startsWith('actros-door-dtc-a16-')?'door-a16':
   blockId?.startsWith('actros-door-dtc-a17-')?'door-a17':
   blockId==='def-dcu'&&doc.materialStructure?.component.id==='nox-1'?'sensors':
   blockId?special[blockId]:undefined;
 if(doc.catalogFolder){
  const a=doc.catalogFolder;
  if(knownSubtype&&knownSubtype!==a.subtype)return [];
  if(doc.catalogDesignation&&(a.system!=='electric'||a.block!=='fuses'||a.subtype!==doc.catalogDesignation.block))return [];
  if(byBlock.length&&(!scopeMatches(blockId!,a.brand,a.series)||a.system!==byBlock[0].system.id||a.block!==byBlock[0].block.id))return [];
  return declaredPlacement(doc,ref);
 }
 if(fuseBlock&&doc.catalogDesignation&&!fuseBlock.subtypes.some(st=>st.id===doc.catalogDesignation?.block))return [];
 const placement=byBlock[0]??(systemByName&&fuseBlock?{system:systemByName,block:fuseBlock}:null);
 if(!placement)return [];
 const {system,block}=placement;
 // Exact known series only; unknown aliases and generic vehicle references stay
 // in the existing catalogue rather than being silently moved into a neighbour.
 return brand.series.filter(m=>doc.models.some(label=>matches(m.catalogLabels,label))&&
   (byBlock.length?scopeMatches(blockId!,brand.id,m.id):brand.id==='ford'&&m.id==='fline')).map(model=>{
  const subtype=block.id==='fuses'&&doc.catalogDesignation?doc.catalogDesignation.block:
    knownSubtype&&block.subtypes.some(s=>s.id===knownSubtype)?knownSubtype:'general';
  const address={brand:brand.id,series:model.id,system:system.id,block:block.id,subtype};
  return {...address,ref:{id:ref.id,version:ref.version},channel:codeChannel(doc),yearFrom:doc.modelYearFrom,yearTo:doc.modelYearTo};
 });
}
export function makeTechFolderDirectory(entries:readonly Entry[]){
 const seen=new Set<string>();
 const placements=entries.flatMap(placeTechFolderEntry).filter(p=>{
  const key=addressKey(p)+'/'+p.channel+'/'+p.ref.id+'/'+p.ref.version;
  if(seen.has(key))return false;
  seen.add(key);return true;
 });
 return {revision:TECH_FOLDER_REVISION,
  brands:brands.map(({id,label,kind,series})=>({id,label,kind,series:series.map(({id,label})=>({id,label}))})),
  systems:systems.map(({id,label,blocks})=>({id,label,blocks:blocks.map(({id,label,subtypes})=>({id,label,subtypes}))})),
  channels:techFolderChannels,knownBlockLabels,placements};
}
