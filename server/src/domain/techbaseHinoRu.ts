import type {TechDocument} from './techbase.ts';

// Russian-market Hino documentation, exact chassis designations only.
// Facts, independently worded diagnostic orientation, not a workshop manual.
type Group='xzu6-mt'|'xzu6-at'|'xzu7-mt'|'xzu7-at'|'gd-leaf'|'gd-air'|'gh-xhr-leaf'|'gh-xhr-air'|'gh-shr-air';
type Variant={label:string;key:string;group:Group};
const add=(group:Group,labels:readonly string[]):Variant[]=>labels.map(label=>({label,key:label.toLowerCase(),group}));
export const HINO_RU_VARIANTS:readonly Variant[]=[
 ...add('xzu6-mt',['XZU600L-WKMGSW3','XZU640L-WKMGSW3','XZU650L-WKMGSW3']),
 ...add('xzu6-at',['XZU640L-WKTGSW3','XZU650L-WKTGSW3']),
 ...add('xzu7-mt',['XZU710L-WKFTTW3','XZU720L-WKFTTW3','XZU720L-ZKFTTW3','XZU730L-WKFTTW3']),
 ...add('xzu7-at',['XZU720L-WKTSSW3','XZU730L-WKTSSW3']),
 ...add('gd-leaf',['GD8JJUA-QHR','GD8JLUA-QHR','GD8JMUA-QHR']),
 ...add('gd-air',['GD8JLUG-QHR','GD8JMUG-QHR']),
 ...add('gh-xhr-leaf',['GH8JJ7A-XHR','GH8JP7A-XHR','GH8JS7A-XHR']),
 ...add('gh-xhr-air',['GH8JJ7G-XHR','GH8JP7G-XHR','GH8JS7G-XHR']),
 ...add('gh-shr-air',['GH8JP7G-SHR','GH8JS7G-SHR']),
];
const group=(...groups:Group[])=>HINO_RU_VARIANTS.filter(v=>groups.includes(v.group));
const exclude=(variants:readonly Variant[],...labels:string[])=>variants.filter(v=>!labels.includes(v.label));
const one=(...labels:string[])=>HINO_RU_VARIANTS.filter(v=>labels.includes(v.label));
const xzu6=group('xzu6-mt','xzu6-at'),xzu7=group('xzu7-mt','xzu7-at'),small=[...xzu6,...xzu7];
const gd=group('gd-leaf','gd-air'),gh=group('gh-xhr-leaf','gh-xhr-air','gh-shr-air'),large=[...gd,...gh];
const leaf500=group('gd-leaf','gh-xhr-leaf'),air500=group('gd-air','gh-xhr-air','gh-shr-air');
const ghXHR=group('gh-xhr-leaf','gh-xhr-air'),ghSHR=group('gh-shr-air');
type Row=readonly [string,string|number,string,string?];
type Card={suffix:string;title:string;system:string;models:readonly Variant[];path:readonly [string,string,string];purpose:string;placement:string;signal:string;checks:string;aliases?:readonly string[];rows?:readonly Row[];caution?:string};
const engineSystem='Двигатель',transmission='Трансмиссия',electric='Электрика',brakes='Тормозная система',exhaust='Доочистка выхлопа',suspension='Подвеска';
const identityCheck='Сверить полный код шасси, установленную маркировку узла и версию ЭБУ/ПО. До замены деталей сохранить исходный код и контекст неисправности.';
const engineRows=(volume:number,power:number,torque:number,rpm:string):Row[]=>[
 ['Рабочий объём',volume,'см³'],['Заявленная максимальная мощность',power,'кВт','При 2500 об/мин по спецификации, не измерительный порог.'],['Заявленный максимум момента',torque,'Н·м','При '+rpm+' об/мин по спецификации, не порог DTC.'],
];
const engineCard=(suffix:string,models:readonly Variant[],label:string,rows:readonly Row[],systemInfo:string,caution?:string):Card=>({
 suffix:'engine-'+suffix,title:'Двигатель '+label,system:engineSystem,models,path:['Точное шасси',label,'Выбор документа ЭБУ'],
 purpose:'Перед чтением определить семейство двигателя. '+systemInfo,
 placement:'Маркировка двигателя и идентификатор ЭБУ проверяются на конкретном автомобиле; расположение электроразъёма и путь жгута не установлены.',
 signal:'Common Rail DENSO по спецификации этих исполнений. Установленный контроллер, распиновка, диагностический протокол и скорость связи не подтверждены.',
 checks:identityCheck+' Не использовать таблицу другого двигателя только из-за общего семейства.',
 aliases:[label,'DENSO','Common Rail'],rows,caution
});
const gearboxCard=(suffix:string,models:readonly Variant[],label:string,steps:number,first:string,last:string,kind:'manual'|'auto',note:string):Card=>({
 suffix:'gearbox-'+suffix,title:'КПП '+label,system:transmission,models,path:['Маркировка КПП',label,'Соответствующая диагностика'],
 purpose:kind==='manual'?'Механическая коробка. Наличие отдельного диагностируемого блока КПП не следует из модели механической передачи.':'Гидромеханическая АКПП. Не выбирать порядок проверки механического сцепления.',
 placement:'Идентификационная табличка фактически установленной КПП; физические координаты датчиков, модулей и разъёмов не опубликованы.',
 signal:note+' Передаточные числа — каталожные, не допустимая погрешность скорости/датчика.',
 checks:identityCheck+' При расхождении обозначений не переносить схему другой коробки.',
 aliases:[label,kind==='manual'?'МКПП':'АКПП'],rows:[['Количество передач вперёд',steps,'ступ.'],['Первая передача',first,'безразм.'],['Высшая передача',last,'безразм.']]
});
const electricCard=(suffix:string,models:readonly Variant[],amps:number,volts?:number,lighting?:string):Card=>({
 suffix:'electric-'+suffix,title:'Бортовое питание и генератор'+(volts?' '+volts+' В':'')+' · '+amps+' А',system:electric,models,
 path:['Маркировка генератора','Бортовая сеть','Проверка цепи питания'],
 purpose:'Подтвердить номинал генератора до подбора запчасти или оценки электропитания. Номинальный '+amps+' А не означает, что ток такого значения должен наблюдаться постоянно.',
 placement:'Точка измерения, размещение предохранителей и трасса проводки не подтверждены.',
 signal:(volts?'Номинальная бортовая сеть '+volts+' В; это не рабочий диапазон в каждой цепи.':'В проверенном источнике задан номинал генератора, но напряжение сети для этой группы не подтверждено.')+(lighting?' '+lighting:'')+' Наличие диагностической розетки не определяет её контакты либо протокол.',
 checks:'Сверить табличку генератора и фактическую схему по VIN, состояние питания и массы. Не подавать пробное питание на неизвестные сигнальные контакты.',
 aliases:['генератор','питание'],rows:[['Номинальный ток генератора',amps,'А'],...(volts?[['Номинальное напряжение сети',volts,'В'] as const]:[])]
});
const fuelCard=(suffix:string,models:readonly Variant[],litres:number):Card=>({
 suffix:'fuel-'+suffix,title:'Топливный бак · '+litres+' л',system:engineSystem,models,path:['Точное шасси','Бак '+litres+' л','Проверка комплектации'],
 purpose:'Различать заявленные ёмкости бака до проверки жалоб на уровень топлива. Указана вместимость штатного исполнения, не фактический остаток или диапазон датчика.',
 placement:'Место датчика, крепление бака, форма и распиновка не подтверждены.',
 signal:'Электрическая характеристика датчика, его питание и номер контакта в спецификации не заданы.',
 checks:'Перед подбором уточнить код шасси и маркировку бака. При изменённом баке/надстройке использовать фактическую конфигурацию, не делать калибровку по одной ёмкости.',
 aliases:['бак','уровень топлива'],rows:[['Заявленная ёмкость топливного бака',litres,'л']]
});

const cards:readonly Card[]=[
 engineCard('n04c-wl',group('xzu6-mt','xzu6-at','xzu7-at'),'N04C-WL',engineRows(4009,110,420,'1400–2500'),'4-цилиндровый дизель Euro 5, с EGR и фильтром частиц. Таблица XZU7 AT и российская спецификация согласуются по 110 кВт и 420 Н·м.','График в брошюре не используется вместо таблицы.'),
 engineCard('n04c-wm',group('xzu7-mt'),'N04C-WM',engineRows(4009,121,464,'1400–2500'),'4-цилиндровый дизель Euro 5 с EGR и фильтром частиц; это другой вариант N04C чем WL.'),
 engineCard('j08e-gd',gd,'J08E-WB',[['Рабочий объём',7684,'см³'],['Заявленный максимум момента',794,'Н·м','При 1500 об/мин по сводному PDF; не порог DTC.']],'6-цилиндровый дизель Euro 5, SCR. В сводном PDF GD указаны 191 кВт, но отдельные строки обзорного сайта содержат 192–195 кВт.','HOLD мощности в числовых параметрах: расхождение редакций не разрешено, табличка двигателя обязательна.'),
 engineCard('j08e-gh-xhr',ghXHR,'J08E-WA',engineRows(7684,206,883,'1500'),'6-цилиндровый дизель Euro 5, SCR, исполнение XHR. Не применять к SHR.'),
 engineCard('j08e-gh-shr',ghSHR,'J08E · суффикс не подтверждён',engineRows(7684,195,794,'1500'),'6-цилиндровый дизель Euro 5, SCR. По мощности и моменту источники согласуются, но PDF указывает WA, а веб-спецификация — WB.','HOLD суффикса WA/WB; не выбирать профиль двигателя до проверки маркировки.'),
 gearboxCard('re50',group('xzu6-mt'),'AISIN RE50',5,'5.342','0.712','manual','Для этой группы указан гидравлический привод сухого сцепления.'),
 gearboxCard('re61',group('xzu7-mt'),'AISIN RE61',6,'6.370','0.703','manual','Для этой группы указан гидравлический привод сухого сцепления.'),
 gearboxCard('a860e',group('xzu6-at','xzu7-at'),'AISIN A860E',6,'3.742','0.634','auto','Общее обозначение A860E не означает одинаковое передаточное число ведущего моста у XZU6 и XZU7.'),
 gearboxCard('lj06',gd,'HINO LJ06',6,'6.477','0.723','manual','Гидравлический привод сцепления с пневмоусилителем; не переносить на GH.'),
 gearboxCard('m009dd',ghXHR,'HINO M009DD',9,'14.056','1.000','manual','Прямой высший ряд по спецификации XHR; не ZF 9S1110.'),
 gearboxCard('9s1110',ghSHR,'ZF 9S1110',9,'12.728','1.000','manual','Ветвь SHR; параметры КПП не переносятся на HINO M009DD.'),
 electricCard('xzu6',xzu6,80),
 electricCard('xzu7',xzu7,80,24,'Основные фары — галогенные, противотуманные — LED по заводской спецификации.'),
 electricCard('500-leaf',leaf500,90),
 electricCard('500-air',air500,90,24,'Основные и передние противотуманные фары — галогенные по проверенным PDF.'),
 {suffix:'brakes-300',title:'Гидравлические тормоза и ABS/VSC',system:brakes,models:small,path:['Гидравлический привод','Дисковые тормоза','ABS / VSC'],
  purpose:'У серии 300 этих исполнений двухконтурный гидропривод с вакуумным усилителем, вентилируемые диски на обеих осях. Не применять пневматические карты 500.',
  placement:'Стояночный механизм описан на выходном валу КПП; точки измерения и конкретный гидроблок неизвестны.',
  signal:'ABS и VSC заявлены. Номера исполнительных блоков и датчиков, давления и схемы не подтверждены. Easy Start относится к МКПП; не распространять на АКПП.',
  checks:'При предупреждении о неисправности тормозов отказаться от движения до проверки тормозной системы специалистом. Считать исходные ошибки с точного блока, не менять компонент по одному сообщению.',
  aliases:['ABS','VSC','гидравлические тормоза']},
 {suffix:'brakes-500',title:'Пневматические тормоза и ABS/VSC',system:brakes,models:large,path:['Пневматические контуры','Барабанные тормоза','ABS / VSC'],
  purpose:'В этих GD/GH пневматический привод разделён по осям, барабанные тормоза спереди и сзади. Не применять гидравлическую карту 300.',
  placement:'Стояночное торможение связано с пружинными энергоаккумуляторами задней оси. Точки давления, порты и номера модуляторов не установлены.',
  signal:'Заявлены ABS, ASR и VSC. Не считать из этого установленный тип EBS или электроника конкретного производителя.',
  checks:'При предупреждении о малом давлении или отказе тормозов не выезжать до проверки специалистом. Сохранить код и блок, сверить штатную схему, не разъединять под давлением.',
  aliases:['ABS','ASR','VSC','пневматические тормоза']},
 {suffix:'dpf-xzu',title:'EGR и фильтр частиц (DPR)',system:exhaust,models:small,path:['Дизель N04C','EGR / катализатор','Фильтр частиц'],
  purpose:'По российской спецификации в этих вариантах N04C присутствуют EGR, каталитический нейтрализатор и сажевый фильтр. Нельзя переносить SCR-карты серии 500.',
  placement:'Схема выпуска, физическое положение датчиков и их каталожные номера не установлены.',
  signal:'Не выводить наличие конкретного датчика NOx, диапазон дифференциального давления или команду регенерации из обзорного каталога.',
  checks:identityCheck+' Для жалобы на фильтр сохранить параметры и код, использовать штатную инструкцию владельца и сервисную процедуру для конкретного двигателя.',
  aliases:['DPR','DPF','EGR']},
 {suffix:'scr-gd-gh',title:'SCR и бак реагента · 28 л',system:exhaust,models:large,path:['Двигатель J08E','Доочистка SCR','Бак реагента'],
  purpose:'Для указанных GD/GH Euro 5 заводской источник описывает SCR. Номинальный объём ёмкости реагента не является показанием уровня при диагностике.',
  placement:'Указан бак реагента; расположение DCU, дозатора и трасса линий не подтверждены.',
  signal:'Номинальный объём 28 л. Тип контроллера, контакты, идентификаторы DTC и токи исполнительных устройств не установлены.',
  checks:identityCheck+' Не отключать систему нейтрализации, не смешивать данные с DPF серии 300; проверять по заводской документации.',
  aliases:['SCR','AdBlue','мочевина'],rows:[['Номинальная вместимость бака реагента',28,'л']]},
 fuelCard('60',one('XZU600L-WKMGSW3'),60),
 fuelCard('100',[...exclude(xzu6,'XZU600L-WKMGSW3'),...one('XZU720L-ZKFTTW3')],100),
 fuelCard('150',exclude(xzu7,'XZU720L-ZKFTTW3'),150),
 fuelCard('300',gd,300),
 fuelCard('390',gh,390),
 {suffix:'suspension-leaf',title:'Рессорная задняя подвеска GD/GH',system:suspension,models:leaf500,path:['Шасси GD / GH','Листовая рессорная подвеска','Проверка конфигурации'],
  purpose:'Эти обозначения относятся к задней рессорной подвеске по российской модельной таблице. Нельзя подбирать пневмобаллон по общему названию GD/GH.',
  placement:'Задняя ось; точные крепления, артикул и датчики не подтверждены.',
  signal:'Наличие отдельного ЭБУ управления высотой не установлено. Указанный тип подвески сам по себе не подтверждает электронное управление.',
  checks:'Сверить обозначение шасси и фактическое исполнение подвески. Для ремонта использовать документацию по VIN и установленным узлам.',
  aliases:['листовые рессоры','задняя подвеска']},
 {suffix:'suspension-air',title:'Пневматическая задняя подвеска GD/GH',system:suspension,models:air500,path:['Шасси GD / GH','Пневматические упругие элементы','Проверка конфигурации'],
  purpose:'Для этих точных исполнений задняя подвеска пневматическая; соседние суффиксы с листовыми рессорами не входят в область.',
  placement:'Задняя ось; координаты пневмоклапанов, датчиков и ЭБУ не опубликованы.',
  signal:'Наличие пневматических элементов не подтверждает ECAS конкретного производителя, распиновку, канал или диагностический алгоритм.',
  checks:'Перед работой с подвеской обеспечить механическую безопасность автомобиля, не разгерметизировать или активировать неизвестный контур. Сверить установленный узел и точную схему.',
  aliases:['пневмоподвеска','задняя подвеска']},
];

const condition='Факт для перечисленных исполнений из спецификации, не измерительный допуск или норматив ремонта.';
export const HINO_RU_BLOCK_SCOPES:ReadonlyMap<string,ReadonlySet<string>>=new Map(cards.map(c=>['hino-ru-'+c.suffix,new Set(c.models.map(m=>m.key))]));
export const HINO_RU_MATERIALS:readonly TechDocument[]=cards.map(c=>{
 const id='hino-ru-'+c.suffix;
 return {
  id,title:'Hino RU · '+c.title,system:c.system,kind:'truck',audience:'master',vehicleMake:'Hino',
  models:c.models.map(v=>v.label),componentMake:null,type:'service',language:'RU',
  source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-26',
  catalogSearchAliases:c.aliases,
  warning:'Только перечисленные точные шасси российского рынка, соответствующие проверенной редакции спецификации. Годы изготовления, ECU и диагностические интерфейсы не установлены. '+(c.caution??'Один код шасси не заменяет проверку установленной комплектации.'),
  materialStructure:{version:'r1',block:{id,label:c.system},component:{id,label:c.title},coverage:{location:'unconfirmed',diagram:'functional',parameters:c.rows?.length?'confirmed':'unconfirmed'}},
  ...(c.rows?.length?{materialParameters:{version:'r1',rows:c.rows.map(([label,value,unit,custom])=>({label,value:String(value),unit,condition:custom??condition}))}}:{}),
  illustratedMaterial:{status:'approved',version:'r1',caption:'Авторский функциональный ориентир TrakSOS. Не схема расположения узлов, не распиновка; сверка 26.12.2026.',path:[...c.path],notes:{purpose:c.purpose,placement:c.placement,signal:c.signal,checks:c.checks}},
 } satisfies TechDocument;
});
