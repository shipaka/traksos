import type { TechDocument } from './techbase.ts';

// Our own reference maps of protected functions, not OEM routing diagrams.
const manual='https://media.fordtrucks.com.tr/Uploads/21032025kataloglar/en/fline-usermanual-ingilizce.pdf';
type Circuit={id:string;title:string;sheet:232|233|236;protection:string;load:string;check:string};
const circuits:Circuit[]=[
 {id:'wiper-motor',title:'Мотор стеклоочистителей',sheet:236,protection:'F19 · 20 А',load:'Мотор стеклоочистителей',check:'Если не работают дворники, начните с F19 в малом блоке. F04 в этой же таблице относится сразу к нескольким системам и не заменяет F19. Пины мотора здесь не указаны.'},
 {id:'heated-mirrors',title:'Обогрев зеркал',sheet:236,protection:'F20 · 10 А',load:'Обогрев зеркал',check:'Если не греют оба зеркала, начните с F20 малого блока. При одном неисправном зеркале по одному предохранителю причину не определить.'},
 {id:'power-windows',title:'Стеклоподъёмники и их управление',sheet:233,protection:'F75 · 5 А / F76 · 20 А',load:'Стеклоподъёмники и кнопки',check:'Ford указывает две отдельные позиции для одной группы. Сверьте обе, не меняйте местами 5 и 20 А; отдельные стороны и назначение каждого ответвления таблица не раскрывает.'},
 {id:'socket-12v',title:'Розетка 12 В',sheet:233,protection:'F77 · 7,5 А',load:'Розетка 12 В',check:'Проверьте, что пропало питание именно у 12-вольтовой розетки. Для неё указан F77, не F79 от USB и не F53 от прикуривателя.'},
 {id:'usb-charger',title:'Штатная зарядка USB',sheet:233,protection:'F79 · 20 А',load:'Зарядный модуль USB',check:'Если кабель и устройство исправны, начните с F79. 20 А — номинал защиты ветки, а не допустимый ток на порте USB.'},
 {id:'rain-headlight',title:'Датчик дождя и узел управления светом',sheet:233,protection:'F78 · 5 А',load:'Датчик дождя и узел света',check:'При одновременном отказе этих функций начните с F78. Это не предохранитель ламп фар; расположение датчика, точная распиновка и отдельные ветви в этой таблице не указаны.'},
 {id:'radio',title:'Питание штатного радио',sheet:233,protection:'F74 · 20 А',load:'Штатное радио',check:'Если не включается штатное радио, сверьте F74 большого блока. Не переносите это назначение на питание сторонней магнитолы.'},
 {id:'truck-parking',title:'Левые и правые габариты тягача',sheet:232,protection:'F46 справа / F48 слева · 7,5 А',load:'Габариты тягача',check:'Сначала определите сторону по ходу движения: F46 — правая, F48 — левая, оба по 7,5 А. Не переносите эти номера на габариты прицепа.'},
 {id:'rear-fog',title:'Задний противотуманный свет',sheet:232,protection:'F39 · 3 А',load:'Задний противотуманный свет',check:'Если не работает задний противотуманный свет, начните с F39 большого блока; не заменяйте его предохранителем большего номинала. Тип лампы сверяйте по установленному фонарю.'},
 {id:'horn',title:'Звуковой сигнал',sheet:232,protection:'F60 · 10 А',load:'Звуковой сигнал',check:'Если не работает сигнал, сверьте F60 именно на большом блоке F-LINE. Не берите номер из F-MAX. Тип звукового устройства и трасса до него не установлены.'},
];

export const FORD_FLINE_ELECTRICAL: readonly TechDocument[]=circuits.map(c=>{
 const small=c.sheet===236;
 const box=small?'Малый блок предохранителей':'Большой блок предохранителей';
 return {id:'ford-fline-electrical-'+c.id,title:'F-LINE · '+c.title,audience:'master',kind:'truck',vehicleMake:'Ford Trucks',models:['F-LINE'],componentMake:null,
  system:'Предохранители кабины и освещения',type:'wiring',language:'RU',access:'open',applicability:'model',reviewedOn:'2026-12-14',
  source:'Ford Trucks · F-LINE · печатная стр. '+(c.sheet-4),url:manual+'#page='+c.sheet,
  warning:'Только F-LINE с соответствующим монтажным блоком по этому руководству. Год и комплектация отдельно не подтверждены. Не применять к F-MAX.',
  illustratedMaterial:{status:'approved',version:'r1',path:[box,c.protection,c.load],caption:'Карта назначения предохранителя, не физическая схема проводки. Цвета, точки соединений и распиновку по этой карте не определяют.',
   notes:{purpose:'Карта помогает выбрать защиту нужной функции, а не подтверждает неисправность узла.',placement:box+'; сравните его с рисунком Ford на листе '+(small?235:230)+' перед проверкой.',signal:'Номинал на карте относится к предохранителю. Это не измеренное напряжение и не допустимый ток отдельного потребителя.',checks:c.check}}};
});
