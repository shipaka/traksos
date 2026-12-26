import type {TechDocument} from './techbase.ts';

// Independent facts from the public 2026-12-26 KAMAZ equipment catalogue.
// No drawings, prose, tables or service procedures from OEM are reproduced.
// Exact variant identification only; the sales catalogue does not establish
// manufacturing years, ECU version, bus, DTC, pinout or workshop thresholds.
type Variant={
 key:string; label:string; family:'54901'|'54902'|'65659'|'6595';
 engine:string; power:number; fuel:'дизель'|'СПГ'|'КПГ'; gearbox:string;
 gearboxConflict?:true; wheel:string; cab:'F1H'|'F1D'|'F1A';
 mass:number; massKind:'автопоезд'|'автомобиль'; saddle?:number;
 options?:readonly string[];
};
const common54901={family:'54901',engine:'910.52-460',power:483,fuel:'дизель',wheel:'4×2',cab:'F1H',mass:44000,massKind:'автопоезд',saddle:1170} as const;
const gas54901={...common54901,engine:'950.50-460',power:460,gearbox:'F12JZ22DD · ретардер, КОМ'} as const;
const common54902={family:'54902',engine:'689.510-400',power:390,fuel:'дизель',wheel:'4×2',cab:'F1D',mass:44000,massKind:'автопоезд',saddle:1170,gearboxConflict:true} as const;
const common65659={family:'65659',engine:'910.52-460',power:483,fuel:'дизель',wheel:'6×2-2',cab:'F1H',mass:44000,massKind:'автопоезд',saddle:1200} as const;
const common6595={family:'6595',engine:'910.52-460',power:483,fuel:'дизель',wheel:'6×4',cab:'F1A',mass:41000,massKind:'автомобиль',gearbox:'ЦФ КАМА 2525ТО'} as const;

export const KAMAZ_K5_VARIANTS:readonly Variant[]=[
 {...common54901,key:'54901-70014-ca',label:'54901-70014-СА',gearbox:'F12JZ24DD',options:['EBS','ECAS','ABS','ESP','ASR','AdBlue']},
 {...common54901,key:'54901-70028-ca',label:'54901-70028-СА',gearbox:'F12JZ24DD · КОМ',options:['EBS','ECAS','ABS','ESP','ASR','AdBlue']},
 {...common54901,key:'54901-70026-ca',label:'54901-70026-СА',gearbox:'F12JZ24DD',options:['EBS','ECAS','ABS','ESP','ASR','ДЗК']},
 {...common54901,key:'54901-70030-ca',label:'54901-70030-СА',gearbox:'F12JZ24DD · КОМ',options:['EBS','ECAS','ABS','ESP','ASR','ДЗК']},
 {...gas54901,key:'54901-70908-ma',label:'54901-70908-MA',fuel:'СПГ',options:['EBS','ECAS','ABS','ESP','ASR']},
 {...common54901,key:'54901-70004-ca',label:'54901-70004-СА',gearbox:'F12JZ24DD'},
 {...common54901,key:'54901-70018-ca',label:'54901-70018-СА',gearbox:'F12JZ24DD · КОМ'},
 {...common54901,key:'54901-70024-ca',label:'54901-70024-СА',gearbox:'F12JZ24DD · КОМ'},
 {...common54901,key:'54901-70022-ca',label:'54901-70022-СА',gearbox:'F12JZ24DD',options:['EBS','ECAS','ABS','ESP','ASR','AdBlue']},
 {...gas54901,key:'54901-70902-ma',label:'54901-70902-MA',fuel:'СПГ'},
 {...gas54901,key:'54901-70808-ma',label:'54901-70808-MA',fuel:'КПГ'},
 {...gas54901,key:'54901-70802-ma',label:'54901-70802-MA',fuel:'КПГ'},
 {...common54901,key:'54901-70010-aa',label:'54901-70010-AA',engine:'910.50-560',power:560,gearbox:'F12JZ26DD · ретардер'},
 {...common54902,key:'54902-764-49',label:'54902-764-49',gearbox:'F12JZ22DD · КОМ',options:['EBS','ECAS','ABS','ESP','ASR']},
 {...common54902,key:'54902-768-49',label:'54902-768-49',gearbox:'F12JZ22DD · ретардер, КОМ',options:['EBS','ECAS','ABS','ESP','ASR']},
 {...common65659,key:'65659-70008-ca',label:'65659-70008-СА',gearbox:'F12JZ24DD',options:['EBS','ECAS','ESP','ASR','ДЗК']},
 {...common65659,key:'65659-70010-ca',label:'65659-70010-СА',gearbox:'F12JZ24DD · КОМ',options:['EBS','ECAS','ESP','ASR']},
 {...common65659,key:'65659-70018-ca',label:'65659-70018-CA',gearbox:'F12JZ24DD · КОМ'},
 {...common6595,key:'6595-10792-ca',label:'6595-10792-CA'},
 {...common6595,key:'6595-10992-ca',label:'6595-10992-CA'},
];

export function kamazK5VariantAliases(label:string):string[]{
 // OCR/keyboard variants of visually identical OEM suffix letters only.
 // Never infer that omitted leading digits or another trim denote this chassis.
 const ascii=label.replace(/С/g,'C').replace(/А/g,'A').replace(/М/g,'M');
 const cyrillic=ascii.replace(/([CAM]+)$/u,s=>s.replace(/C/g,'С').replace(/A/g,'А').replace(/M/g,'М'));
 return [...new Set([label,ascii,cyrillic,'КАМАЗ-'+label,'КАМАЗ-'+ascii,'КАМАЗ-'+cyrillic])];
}

const cabWidth={F1H:2500,F1D:2300,F1A:2300} as const;
const cabDescription={F1H:'высокая, ровный пол',F1D:'низкая, тоннель 170 мм',F1A:'низкая, тоннель 170 мм'} as const;

export const KAMAZ_K5_IDENTIFICATION:readonly TechDocument[]=KAMAZ_K5_VARIANTS.map((v):TechDocument=>{
 const id='kamaz-k5-ident-'+v.key, condition='Заявленная характеристика данной комплектации в открытом каталоге КАМАЗ; не контрольный результат измерения.';
 const transmission=v.gearboxConflict?'КПП по табличке':v.gearbox;
 const gearboxNote=v.gearboxConflict
  ? 'Поля каталога противоречат: название КПП — '+v.gearbox+', описание — F12JZ24DD с КОМ. Профиль только после сверки таблички и VIN.'
  : 'Каталог: КПП '+v.gearbox+'. ЭБУ, ПО и интерфейс требуют сверки.';
 const fuelNote=v.fuel==='СПГ'?'СПГ — отличное от КПГ исполнение газовой системы. Не переносить дизельные процедуры и нормы; газовую часть проверяет допущенный специалист.'
  :v.fuel==='КПГ'?'КПГ — не СПГ. Не использовать дизельные или криогенные схемы; газовую часть проверяет допущенный специалист.'
  :'Дизельная комплектация. Не переносить сведения с газовой версии этого же семейства.';
 const options=v.options?.length?'В строке указаны '+v.options.join(', ')+'. Номера ЭБУ неизвестны.':'Оснащение неполное; ABS/EBS, ECAS и иные опции не переносить с соседней версии.';
 return {
  id,title:'КАМАЗ '+v.label+' · идентификация перед диагностикой',audience:'master',kind:'truck',
  vehicleMake:'КАМАЗ',models:[v.label],componentMake:null,system:'Обслуживание',
  type:'service',language:'RU',source:'Документация производителя',access:'open',applicability:'model',
  reviewedOn:'2026-12-26',
  catalogSearchAliases:[...kamazK5VariantAliases(v.label),v.engine,...(v.gearboxConflict?[]:[v.gearbox.split(' · ')[0]])],
  catalogFolder:{brand:'kamaz',series:v.key,system:'maintenance',block:'general',subtype:'general'},
  warning:'Только точная заводская комплектация '+v.label+'. Границы годов выпуска отсутствуют в источнике. Подтвердить по VIN и установленным табличкам. Не доказательство протокола диагностики, совместимости ЭБУ, детали или нормы ремонта.',
  materialStructure:{version:'r1',block:{id:'kamaz-k5-identification',label:'Идентификация комплектации'},component:{id:v.key,label:v.label},
   coverage:{location:'unconfirmed',diagram:'functional',parameters:'confirmed'}},
  materialParameters:{version:'r1',rows:[
   {label:'Мощность в каталоге',value:String(v.power),unit:'л. с.',condition:condition+' Суффикс двигателя не интерпретируется как измеренная мощность.'},
   {label:'Ширина кабины '+v.cab,value:String(cabWidth[v.cab]),unit:'мм',condition},
   {label:v.massKind==='автопоезд'?'Полная масса автопоезда':'Полная масса автомобиля',value:String(v.mass),unit:'кг',condition},
   ...(v.saddle===undefined?[]:[{label:'Высота ССУ снаряжённого тягача',value:String(v.saddle),unit:'мм',condition}]),
  ]},
  illustratedMaterial:{status:'approved',version:'r1',caption:'Авторская карта выбора комплектации, не схема расположения узлов или подключения. Дата сверки — 26.12.2026.',
   path:[v.label,v.engine,transmission],
   notes:{
    purpose:'Не перепутать семейство двигателя, тип топлива и КПП при выборе диагностической документации. Двигатель '+v.engine+'; топливо: '+v.fuel+'. '+fuelNote,
    placement:'Колёсная формула '+v.wheel+'; кабина '+v.cab+' ('+cabDescription[v.cab]+'). Расположение ЭБУ, разъёма и жгутов не установлено. Указанный размер кабины не является координатой компонента.',
    signal:gearboxNote+' '+options+' SAE J1939, фирменный протокол, пины и скорость не подтверждены.',
    checks:'Сначала сверить VIN/полное обозначение шасси, тип топлива, маркировку двигателя и КПП; затем записать номер ЭБУ и версию ПО. Сохранить исходные DTC без очистки. При расхождении обозначений выбрать документацию для фактически установленного узла, не заменять блок по одному коду.',
   }
  },
 };
});
