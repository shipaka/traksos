import type {TechDocument} from './techbase.ts';
const configs=[
 ['c5','8520-000','ZF 9S1310TO','leaf',1350,10400,17800,'315/80R22.5'],
 ['c5','8520-002','ZF 9S1310TO','leaf',1270,10400,17800,'315/70R22.5'],
 ['c5','8520-030','ZF 9S1310TO','air',1250,10400,17800,'315/80R22.5'],
 ['c5','8520-031','ZF 9S1310TO','air',1150,10400,17800,'315/70R22.5'],
 ['c5','8580-000','Fast Gear 9JS135TA','leaf',1350,10400,17850,'315/80R22.5'],
 ['c5','8580-002','Fast Gear 9JS135TA','leaf',1270,10400,17850,'315/70R22.5'],
 ['c5','8580-030','Fast Gear 9JS135TA','air',1250,10400,17850,'315/80R22.5'],
 ['c5','8580-031','Fast Gear 9JS135TA','air',1150,10400,17850,'315/70R22.5'],
 ['c9','520-030','ZF 16S2520TO','air',1250,10500,18550,'315/80R22.5'],
 ['c9','520-031','ZF 16S2520TO','air',1150,10500,18550,'315/70R22.5'],
 ['c9','520-032','ZF 16S2520TO','air',1050,10300,18350,'315/60R22.5 спереди, 295/60R22.5 сзади'],
 ['c9','570-030','Fast Gear 16JS200TA','air',1250,10500,18550,'315/80R22.5'],
 ['c9','570-031','Fast Gear 16JS200TA','air',1150,10500,18550,'315/70R22.5'],
 ['c9','570-032','Fast Gear 16JS200TA','air',1050,10300,18350,'315/60R22.5 спереди, 295/60R22.5 сзади'],
] as const;
export type Maz5440SConfigSketch=`maz-5440-${'c5'|'c9'}-${'air'|'leaf'}-config`;

export const MAZ_5440_S_CONFIGS:readonly TechDocument[]=configs.map(([family,suffix,gearbox,suspension,height,load,weight,tires])=>{
 const c5=family==='c5',model=c5?'5440С5':'5440С9',full=model+'-'+suffix;
 const id='maz-5440-'+family+'-'+suffix+'-configuration';
 const engine=c5?'ЯМЗ-53603.10':'ЯМЗ-653.10',hp=c5?'330':'422';
 const rear=suspension==='leaf'?'Рессорная задняя подвеска':'Пневматическая задняя подвеска';
 return{id,title:'МАЗ-'+full+' · '+gearbox,kind:'truck',audience:'master',vehicleMake:'МАЗ',models:[model,full],componentMake:null,
  system:'Идентификация шасси и агрегатов',type:'service',language:'RU',access:'open',applicability:'model',
  source:'Документация производителя',reviewedOn:'2026-12-15',
  warning:'Только исполнение '+full+' из официального каталога. Сверьте полный индекс на табличке и реально установленные агрегаты: модельный год, K06, датчики давления и CAN этот лист не определяет.',
  materialStructure:{version:'r1',block:{id:'maz-'+family+'-chassis',label:'Шасси '+model},component:{id,label:full},
   coverage:{location:'confirmed',diagram:'functional',parameters:'confirmed'}},
  materialParameters:{version:'r1',rows:[
   {label:'Высота по седлу',value:String(height),unit:'мм',condition:'Каталожное значение '+full+'; не регулировочная цель.'},
   {label:'Нагрузка по седлу',value:String(load),unit:'кг',condition:'Каталожная строка исп. '+full+'; не разрешение на конкретную перевозку.'},
   {label:'Полная масса автомобиля',value:String(weight),unit:'кг',condition:'По каталогу, параметры фактической машины сверять отдельно.'},
   {label:'Мощность '+engine,value:hp,unit:'л.с.',condition:'Заводская спецификация '+full+'.'},
  ]},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:`maz-5440-${family}-${suspension}-config`,path:[engine,gearbox,rear],
   caption:'Авторская карта выбора исполнения. Положение зон условное; не установочный чертёж, не тормозная схема и не расшифровка CAN.',
   notes:{purpose:'Отличить '+full+' от соседних исполнений с другой КПП, подвеской или высотой седла.',
    placement:'Ориентиры: передняя часть под кабиной, КПП позади двигателя, задняя ведущая ось. Тип задней подвески по каталогу: '+rear.toLowerCase()+'.',
    signal:'Шины по каталогу: '+tires+'. Кабина '+(c5?'5440, большая рестайлинг с низкой крышей.':'6431, большая рестайлинг.')+' Никаких контактов, артикула, аналога или параметров CAN по этой таблице не определяют.',
    checks:'Сначала сверьте суффикс '+suffix+' и маркировку КПП. При жалобе на подвеску подтвердите тип установленного узла, прежде чем открывать схему. По названию «Простор» не подбирайте блок или датчик.'}},
 };
});
