import type {TechDocument} from './techbase.ts';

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

// Navigation inventory, not a claim that every unit or option is installed.
// Separate series stay separate even if an old document has a generic family name.
const brands:readonly Brand[]=[
 truck('scania','Scania',[series('p','P'),series('g','G'),series('r','R'),series('r420','R420','R 420'),series('r-euro6-2024','R Euro 6 2024+'),series('p420','P420','P 420'),series('s','S'),series('l','L'),series('four','4 Series','4-series'),series('124','124')],'Скания'),
 truck('volvo','Volvo',[series('fh','FH'),series('fh3','FH3','FH 3'),series('fh4','FH4','FH 4','FH (4)','Volvo FH4'),series('fm','FM'),series('fmx','FMX'),series('fe','FE'),series('fl','FL'),series('vnl','VNL')],'Вольво','Volvo Trucks'),
 truck('mercedes','Mercedes-Benz',[series('actros','Actros'),series('actros-mp2','Actros MP2'),series('actros-mp3','Actros MP3'),series('actros-mp4','Actros MP4'),series('actros-mp5','Actros MP5','Actros 5'),series('arocs','Arocs'),series('antos','Antos'),series('atego','Atego'),series('axor','Axor'),series('econic','Econic')],'Мерседес','Mercedes-Benz Trucks'),
 truck('maz','МАЗ',[series('5440','5440','МАЗ-5440'),series('5440c5','5440С5','МАЗ-5440С5'),series('5440c9','5440С9','МАЗ-5440С9'),series('5440b9','5440В9','МАЗ-5440В9'),series('5440v9','5440V9','МАЗ-5440V9'),series('6430','6430','МАЗ-6430'),series('6312','6312','МАЗ-6312')],'MAZ'),
 truck('ford','Ford Trucks',[series('fmax','F-MAX'),series('fline','F-LINE'),series('cargo','Cargo')],'Ford','Форд'),
 truck('renault','Renault Trucks',[series('t','T'),series('t-high','T High'),series('c','C'),series('k','K'),series('d','D'),series('premium','Premium'),series('magnum','Magnum'),series('kerax','Kerax'),series('midlum','Midlum')],'Renault','Рено'),
 truck('man','MAN',[series('tgx','TGX'),series('tgs','TGS'),series('tgm','TGM'),series('tgl','TGL'),series('tga','TGA')],'МАН'),
 truck('daf','DAF',[series('xf','XF'),series('xd','XD'),series('xg','XG'),series('xg-plus','XG+'),series('cf','CF'),series('lf','LF')],'ДАФ'),
 truck('iveco','Iveco',[series('stralis','Stralis'),series('stralis-eu6','Stralis Euro VI'),series('eurocargo','Eurocargo'),series('eurocargo-eu6','Eurocargo Euro VI'),series('s-way','S-Way'),series('trakker','Trakker')],'Ивеко'),
 truck('kamaz','КАМАЗ',[series('5490','5490','КАМАЗ-5490'),series('54901','54901','КАМАЗ-54901'),series('65115','65115','КАМАЗ-65115'),series('43118','43118','КАМАЗ-43118'),series('6520','6520','КАМАЗ-6520')],'KAMAZ'),
 truck('isuzu','Isuzu',[series('n','N series','N-Series'),series('f','F series','F-Series'),series('c-e','C/E series')]),
 truck('hino','Hino',[series('300','300'),series('500','500'),series('700','700')]),
 truck('fuso','Fuso',[series('canter','Canter'),series('fighter','Fighter'),series('super-great','Super Great')],'Mitsubishi Fuso'),
 truck('shacman','Shacman',[series('f2000','F2000'),series('f3000','F3000'),series('x3000','X3000'),series('x5000','X5000'),series('x6000','X6000')],'SHACMAN'),
 truck('sitrak','Sitrak',[series('c7h','C7H'),series('c9h','C9H')]),
 trailer('krone','KRONE',[series('load-carrier','Load Carrier'),series('cool-liner','Cool Liner'),series('profi-liner','Profi Liner')]),
 trailer('schmitz','Schmitz Cargobull',[series('s-ko','S.KO'),series('s-cs','S.CS'),series('s-ki','S.KI')]),
 trailer('kogel','Kögel',[series('cargo','Cargo'),series('cool','Cool')]),
 trailer('wielton','Wielton',[series('ns','NS'),series('nw','NW')]),
];
const l=(id:string,label:string):Label=>({id,label});
const block=(id:string,label:string,sourceBlockIds:readonly string[]=[],subtypes:readonly Label[]=[]):Block=>({id,label,sourceBlockIds,
 subtypes:[l('general','Материалы блока'),...subtypes]});
const controls=[l('controllers','Контроллеры'),l('sensors','Датчики'),l('actuators','Исполнительные механизмы')];
const systems:readonly System[]=[
 {id:'engine',label:'Двигатель',catalogLabels:['Двигатель','Управление двигателем','Система управления двигателем','Двигатель и топливная система'],blocks:[
  block('control','Управление двигателем',['om471-sensors','maz-5440v9-yamz651-edc7-control','maz-5440v9-yamz651-edc7-sensors','maz-5440v9-yamz651-edc7-actuators'],controls),block('fuel','Топливная аппаратура',['maz-5440v9-yamz651-edc7-fuel'],[l('injection','Впрыск'),l('pressure','Контроль давления')]),block('cooling','Охлаждение и смазка',['om471-thermal-*','volvo-fh4-la'])]},
 {id:'transmission',label:'Трансмиссия',catalogLabels:['Трансмиссия','КПП','Коробка передач','PowerShift','PowerShift 3'],blocks:[
  block('tcm','Управление КПП и TCM',['actros-tcm-*','actros-y900-*','actros-963-tcm-*'],controls),block('gearbox','Коробка передач и привод',['maz-fastgear-*']),block('clutch','Сцепление'),block('retarder','Ретардер и интардер',['actros-963-control-dtc-rcm'])]},
 {id:'brakes',label:'Тормоза',catalogLabels:['Тормоза','Тормозная система','Пневматические тормоза','Электронная тормозная система','ABS/EBS'],blocks:[
  block('abs-ebs','ABS и EBS',['actros963-ebs-components-ecu','actros963-ebs-components-request','actros963-ebs-components-wear','actros963-ebs-components-valves','maz-5440-s-abs','maz-5440-s-brake-view-abs','maz-5440-s-brake-view-asr'],[...controls,l('abs-indicators','Индикация АБС'),l('asr-indicators','Индикация ПБС')]),block('air','Подготовка воздуха',['actros-963-haldex-a18']),block('parking','Стояночный тормоз',['actros963-ebs-components-parking']),block('trailer','Тормоза прицепа и интерфейс',['actros963-ebs-components-trailer','maz-5440-s-brake-view-trailer'])]},
 {id:'suspension',label:'Подвеска и рулевое',catalogLabels:['Подвеска','Пневмоподвеска','Рулевое управление'],blocks:[
  block('level','Управление уровнем и ECAS',['maz-5440-air-*','actros-clcs-*','actros-963-control-dtc-clcs'],[...controls,l('remote','Пульт управления'),l('indicators','Индикация')]),block('steering','Рулевое управление',['actros-963-asa-*']),block('axles','Оси и датчики')]},
 {id:'electric',label:'Электрика и питание',catalogLabels:['Электрика','Электрооборудование','Электропитание','Наружное освещение','АКБ и выключатель питания','Питание кабины','Предохранители кабины и освещения'],blocks:[
  block('battery','АКБ и выключатель питания',['maz-5440-s-battery-tray','maz-5440-s-battery-wall','maz-5440-s-battery-dash','maz-5440-s-battery-signal','maz-5440-s-battery-timeline'],[l('battery','Батареи'),l('switch','Выключатели')]),
  block('fuses','Предохранители и реле',['actros-gm','actros-963-fuses-*','actros-relay-*','maz-5440-s-lower-carrier','maz-5440-s-electronic-carrier'],[l('small','Малый блок'),l('main','Большой блок')]),
  block('lighting','Свет и сигнализация',['maz-5440-s-lamps-front','maz-5440-s-lamps-rear','maz-5440-s-lamps-side','maz-5440-s-lamps-fog', 'maz-5440-s-lamps-coupling','actros-sca-front-*'],[l('front','Передние фонари'),l('rear','Задние фонари'),l('work-lights','Рабочие фонари надстройки'),l('warning-lights','Дополнительный свет и маяки')]),
  block('acoustic','Звуковые сигналы'),block('cab-power','Питание кабины',['maz-5440-s-cab-power-cab','maz-5440-s-cab-power-frame','maz-5440-s-cab-power-dash','maz-5440-s-cab-power-converter'],[l('sockets','Розетки и преобразователи')]),block('starting','Стартер и генератор',['actros-963-start-charge-*'])]},
 {id:'network',label:'Связь, CAN и приборы',catalogLabels:['CAN','Сети связи','Приборная панель','Комбинация приборов','Управление автомобилем'],blocks:[
  block('gateway','Шлюз и сети связи',['actros-963-cab-dtc-cgw','actros-cgw-network-*']),block('cluster','Комбинация приборов',['actros-963-cab-dtc-icuc','maz-5440-s-brake-display','actros-driving-speed-main']),block('interfaces','Диагностические разъёмы и интерфейсы',['actros-963-connect-*']),block('sid','Камеры и дисплей SID'),block('cab-electronics','Электронное оснащение кабины',['maz-5440-s-cab-power-roof','maz-5440-s-cab-power-radio','maz-5440-s-cab-power-center'],[l('roof','Верхняя консоль'),l('radio','Радиооборудование'),l('center','Центральная панель')])]},
 {id:'exhaust',label:'Доочистка выхлопа',catalogLabels:['Доочистка выхлопа','Доочистка выхлопных газов','SCR / AdBlue'],blocks:[
  block('scr','SCR и AdBlue',['om471-m5z-adblue','om471-m5z-eatu'],controls),block('dpf','DPF и регенерация'),block('nox','Датчики NOx и температуры')]},
 {id:'body',label:'Кабина и кузов',catalogLabels:['Кабина','Кузов','Климат','Отопление и вентиляция','Климатическая установка'],blocks:[
  block('climate','Отопление и климат',['volvo-fh4-climate-*','maz-5440-s-hvac-*','actros-climate-*','actros-water-heater-*','actros-ith-dtc','actros-iac-dtc','actros-body-dtc-hvac'],[l('display','Сообщения дисплея'),l('heater-control','Управление подогревателем')]),block('cab','Двери, стеклоочистители и кабина',['volvo-fh4-door-*','volvo-fh4-wiper-*','volvo-fh4-comfort-*','volvo-fh4-ka','maz-5440-s-cabvis-*','actros-door-dtc-*','actros-963-cab-doors-*','actros-cab-visibility-*'],[l('door-a16','A16 · дверь водителя'),l('door-a17','A17 · дверь пассажира')]),block('body-builder','Подключение надстройки',['volvo-fh4-na','volvo-fh4-nb','ford-fmax-zone-*'])]},
 {id:'chassis',label:'Шасси и сцепка',catalogLabels:['Шасси','Сцепка','Седельно-сцепное устройство'],blocks:[
  block('frame','Рама и навесные узлы',['maz-c5-chassis','maz-c9-chassis','maz-5440-s-front-service-*']),block('fifth-wheel','Седло и сцепка',['maz-5440-s-fifthwheel-*']),block('aux','Вспомогательные агрегаты')]},
 {id:'maintenance',label:'Обслуживание и эксплуатация',catalogLabels:['Эксплуатация','Обслуживание','ТО'],blocks:[block('general','Общие процедуры'),block('inspection','Проверки и интервалы')]},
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
 return [{...address,ref,channel:codeChannel(doc),yearFrom:doc.modelYearFrom,yearTo:doc.modelYearTo}];
}
export function placeTechFolderEntry(doc:Entry){
 const ref=doc.illustratedRef;
 if(!ref||ref.id!==doc.id||!/^r[1-9]\d{0,5}$/.test(ref.version)||doc.applicability!=='model'||!doc.vehicleMake)return [];
 if(doc.catalogFolder)return declaredPlacement(doc,ref);
 const brand=brands.find(b=>b.kind===doc.kind&&matches(b.catalogLabels,doc.vehicleMake!));
 const blockId=doc.materialStructure?.version===ref.version?doc.materialStructure.block.id:null;
 const byBlock=blockId?systems.flatMap(system=>system.blocks.filter(block=>block.sourceBlockIds?.some(
  id=>id.endsWith('*')?blockId.startsWith(id.slice(0,-1)):blockId===id)).map(block=>({system,block}))):[];
 const systemByName=systems.find(s=>matches(s.catalogLabels,doc.system));
 const fuseBlock=systemByName?.id==='electric'&&doc.catalogDesignation?systemByName.blocks.find(b=>b.id==='fuses'):null;
 if(!brand||byBlock.length>1)return [];
 const placement=byBlock[0]??(systemByName&&fuseBlock?{system:systemByName,block:fuseBlock}:null);
 if(!placement)return [];
 const {system,block}=placement;
 // Exact known series only; unknown aliases and generic vehicle references stay
 // in the existing catalogue rather than being silently moved into a neighbour.
 return brand.series.filter(m=>doc.models.some(label=>matches(m.catalogLabels,label))).map(model=>{
  const subtypes:Readonly<Record<string,string>>={'maz-5440-s-lamps-front':'front','maz-5440-s-lamps-rear':'rear',
    'maz-5440-s-battery-tray':'battery','maz-5440-s-battery-wall':'switch',
    'maz-5440-s-cab-power-cab':'sockets','maz-5440-s-cab-power-frame':'sockets',
    'maz-5440-s-cab-power-dash':'sockets','maz-5440-s-cab-power-converter':'sockets',
    'maz-5440-s-cab-power-roof':'roof','maz-5440-s-cab-power-radio':'radio','maz-5440-s-cab-power-center':'center',
    'maz-5440-air-cab':'remote','maz-5440-air-pendant':'remote','maz-5440-air-dash':'indicators',
    'maz-5440-s-brake-view-abs':'abs-indicators','maz-5440-s-brake-view-asr':'asr-indicators',
    'maz-5440-s-hvac-display':'display','maz-5440-s-hvac-timer':'heater-control',
    'maz-5440v9-yamz651-edc7-sensors':'sensors','maz-5440v9-yamz651-edc7-actuators':'actuators'};
  const knownSubtype=blockId?.startsWith('actros-door-dtc-a16-')?'door-a16':
    blockId?.startsWith('actros-door-dtc-a17-')?'door-a17':blockId?subtypes[blockId]:undefined;
  const subtype=block.id==='fuses'&&doc.catalogDesignation?doc.catalogDesignation.block:
    knownSubtype&&block.subtypes.some(s=>s.id===knownSubtype)?knownSubtype:'general';
  const address={brand:brand.id,series:model.id,system:system.id,block:block.id,subtype};
  return {...address,ref,channel:codeChannel(doc),yearFrom:doc.modelYearFrom,yearTo:doc.modelYearTo};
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
