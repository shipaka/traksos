import type {TechDocument} from './techbase.ts';

const edition='Volvo Trucks 89141432, FH (4), CHID A740874–, B645496–, D200003–, W112925– только в соответствующих сериях. Сверьте полный номер шасси и оснащение. Указанная редакция не определяет применимость по одному году.';
const group={
 KA:[94,'Опрокидывание кабины'],
 LA:[95,'Централизованная смазка'],
 NA:[96,'Надстройка · BBM'],
 NB:[97,'Надстройка · VMCU'],
} as const;
type Row={key:string;sheet:keyof typeof group;code:string;title:string;purpose:string;check:string;signal:string;rating?:string};
const rows:readonly Row[]=[
 {key:'ka-k28',sheet:'KA',code:'K28',title:'Реле насоса кабины',purpose:'K28 в FRC коммутирует силовую ветвь насоса опрокидывания кабины. В KA показано управление реле из VMCU.',check:'Отличите отсутствие команды на реле от отсутствия питания насоса; сверьте схему KA на машине. Не перемыкайте реле.',signal:'Управление VMCU → K28; силовая ветвь K28 → F45 → насос.'},
 {key:'ka-f45',sheet:'KA',code:'F45',title:'Предохранитель насоса кабины',purpose:'F45 стоит в силовой ветви после K28 на листе KA. Номинал держателя F45 не равен маркировке реле.',check:'При отказе подъёма кабины идентифицируйте FRC/F45 по схеме этой машины. Не ставьте предохранитель большего номинала.',signal:'FRC: K28 → F45 → M11 или M11_RHD по исполнению.',rating:'30'},
 {key:'ka-m11',sheet:'KA',code:'M11',title:'Электромотор насоса кабины',purpose:'Лист KA отдельно показывает M11 и вариант M11_RHD для правого руля. Это электромотор насоса, а не датчик положения кабины.',check:'Сначала подтвердите вариант насоса и правильную силовую ветвь. Не подавайте питание напрямую и не работайте под неподдерживаемой кабиной.',signal:'Общая ветвь F45 расходится на обозначения M11 и M11_RHD; выбор только по комплектации.'},
 {key:'ka-s26b',sheet:'KA',code:'S26B',title:'Выключатель насоса на шасси',purpose:'S26B подписан как выключатель насоса опрокидывания кабины на шасси, отдельный от силового реле K28.',check:'Если управление с шасси не действует, проверьте правильность обозначения выключателя и наличие штатной команды; контакты не замыкайте.',signal:'KA выделяет отдельную управляющую ветвь S26B; точка крепления не указана.'},
 {key:'ka-s52-pair',sheet:'KA',code:'S52L',title:'Цепочка S52L и S52R на схеме кабины',purpose:'Справа на листе KA обозначены последовательно S52L и S52R. Этот лист показывает связь между ними, но не расшифровывает роль каждой позиции.',check:'Не назначайте отказ одной стороне по названию. Для назначения выключателей, точки установки или условий срабатывания нужна деталировка конкретной машины.',signal:'Последовательная ветвь: S52L → S52R. Не смешивать с отдельной ветвью S26B.'},
 {key:'la-m14',sheet:'LA',code:'M14',title:'Насос системы смазки',purpose:'M14 относится к системе смазки на отдельном листе LA. Наличие листа в комплекте схем не доказывает, что система установлена на машине.',check:'Сначала установите наличие и исполнение системы смазки по оснащению. Не путайте M14 с насосом опрокидывания M11/M11_RHD.',signal:'LA показывает M14 в ветви насоса смазки; режимы подачи и параметры насоса не даны.'},
 {key:'na-a36',sheet:'NA',code:'A36',title:'Модуль надстройки BBM',purpose:'A36 — BBM. Схема NA показывает отдельные питание и массу, две пары CAN и сигнальные цепи надстройки.',check:'При отсутствии функций надстройки сначала подтвердите наличие BBM и проблему со всем модулем либо только с одной функцией. Не путайте BBM и VMCU.',signal:'F19 питает A36; Backbone 1 и Backbone 2 на A36 показаны отдельными парами.'},
 {key:'na-f19',sheet:'NA',code:'F19',title:'Предохранитель питания BBM',purpose:'В листе NA предохранитель F19 держателя FRC относится к питанию A36 BBM. Это не F88 питания VMCU.',check:'При отсутствии питания BBM сверяйте именно лист NA и метку F19 на держателе указанного исполнения. Не переносите номинал по совпадению F-номера.',signal:'FRC/F19 → вход питания A36 (BBM).',rating:'15'},
 {key:'na-backbone',sheet:'NA',code:'BBM',title:'Две пары CAN модуля A36',purpose:'На листе NA у A36 отдельно показаны Backbone 1 и Backbone 2. У обеих пар есть CAN-H и CAN-L; схема не доказывает, что они взаимозаменяемы.',check:'При поиске нарушения связи сначала определите нужный сегмент по листу и жгуту. Не соединяйте пары между собой.',signal:'Backbone 1: CAN-H/CAN-L; Backbone 2: отдельные CAN-H/CAN-L. Терминация и диагностические команды не приведены.'},
 {key:'nb-a187',sheet:'NB',code:'A187',title:'Модуль VMCU и обмен с надстройкой',purpose:'На листе NB A187 — VMCU. Помимо питания, показаны линии опций надстройки (кран, подъёмная платформа и дополнительное освещение).',check:'Отличите общую потерю функций A187 от отказа одной внешней опции. Сверьте схему фактической надстройки, прежде чем менять блок.',signal:'F88 → питание A187; отдельные сигнальные ветви опций не являются универсальными выходами.'},
 {key:'nb-f88',sheet:'NB',code:'F88',title:'Предохранитель линии надстройки VMCU',purpose:'На листе NB F88 в FRC защищает показанную линию BBI Supply модуля A187. Это не доказательство, что F88 питает весь VMCU.',check:'Сверьте метку F88 и назначение BBI Supply по исполнению. При отказе только надстройки не делайте вывод, что весь VMCU обесточен.',signal:'FRC/F88 → BBI Supply (A187).',rating:'15'},
 {key:'nb-el2-el3',sheet:'NB',code:'EL2',title:'Раздельные ветви рабочего света EL2 и EL3',purpose:'У VMCU схема NB разделяет боковой рабочий свет EL2 и рабочий свет кабины/надстройки EL3. Это интерфейс VMCU, а не карта реле BBEC из листа NE.',check:'При отказе уточните EL2 или EL3 и проверяйте аппаратную часть по схеме надстройки. Не подавайте питание на линию контроллера.',signal:'A187 → две отдельные интерфейсные ветви EL2 и EL3; точки монтажа, реле и пины не заявлены.'},
];
export type VolvoFh4CabTiltBodyBuilderKey=`volvo-fh4-aux-${string}`;
export const VOLVO_FH4_CAB_TILT_BODY_BUILDER:readonly TechDocument[]=rows.map(r=>{
 const id=`volvo-fh4-aux-${r.key}` as const,[page,system]=group[r.sheet];
 const aliases=r.key==='na-backbone'?['BBM','Volvo FH4 BBM']:r.key==='ka-s52-pair'?['Volvo FH4 S52L','Volvo FH4 S52R']:r.key==='nb-el2-el3'?['Volvo FH4 EL2','Volvo FH4 EL3']:r.key==='ka-m11'?['Volvo FH4 M11_RHD','M11_RHD']:[];
 const token=r.key==='ka-s52-pair'?'S52L / S52R':r.key==='nb-el2-el3'?'EL2 / EL3':r.code;
 return {id,title:`Volvo FH4 · ${token} · ${r.title}`,kind:'truck',audience:'master',vehicleMake:'Volvo',models:['FH (4)','Volvo FH4'],
  componentMake:null,system,type:'wiring',language:'RU',access:'open',applicability:'model',source:'Документация производителя',
  ...(aliases.length?{catalogSearchAliases:aliases}:{catalogLiteralCode:r.code}),reviewedOn:'2026-12-16',warning:`${edition} Лист ${r.sheet}, печатная стр. ${page}.`,
  materialStructure:{version:'r1',block:{id:`volvo-fh4-${r.sheet.toLowerCase()}`,label:system},component:{id,label:token},
   coverage:{location:'unconfirmed',diagram:'functional',parameters:r.rating?'confirmed':'unconfirmed'}},
  ...(r.rating?{materialParameters:{version:'r1',rows:[{label:'Номинал '+r.code,value:r.rating,unit:'А',condition:`Держатель FRC, лист ${r.sheet}; сверить исполнение.`}]}}:{}),
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:id,caption:'Функциональная карта TrakSOS. Не трассировка жгута, схема монтажа или инструкция подачи питания.',
   path:['Volvo FH (4)',system,token],notes:{purpose:r.purpose,placement:'Точка монтажа источником не подтверждена.',signal:r.signal+' Артикулы и аналоги не подтверждены.',checks:r.check}}
 };
});
