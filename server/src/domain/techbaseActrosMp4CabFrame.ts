import type { TechDocument } from './techbase.ts';
const cards: ReadonlyArray<[string,string,[string,string,string],string,string]> = [
  [
    "a2-cgw",
    "A2 CGW · центральный шлюз",
    [
      "Кабина · пассажирская сторона",
      "Электроотсек",
      "A2 CGW · шлюз сети"
    ],
    "Связывает сети автомобиля. CDS (A2 a1), COM (A2 a2) и MS (A2 a3) в этом описании — функции внутри A2, а не три отдельных корпуса.",
    "В электроотсеке со стороны пассажира. Физически отличайте A2 от A3 CPC и A7 SCA по маркировке."
  ],
  [
    "a7-sca",
    "A7 SCA · модуль кабины",
    [
      "Кабина · пассажирская сторона",
      "Электроотсек",
      "A7 SCA · модуль кабины"
    ],
    "Собирает сигналы кабинных устройств и управляет частью оборудования кабины. В описанной конфигурации резервная связь с A8 обозначена LIN 6.",
    "На стороне пассажира в электроотсеке; это не рамный A8 и не поздний интегрированный A7 ASAM."
  ],
  [
    "a8-sch",
    "A8 SCH · рамный модуль",
    [
      "Шасси · задняя часть",
      "Правая сторона рамы",
      "A8 SCH · рамный модуль"
    ],
    "Собирает сигналы с шасси и управляет частью его оборудования. Резервный обмен с кабинным A7 проходит по LIN 6; это обозначение связи, не прокладка жгута.",
    "В задней части рамы справа по ходу движения. Точная точка крепления по шасси из этого листа не следует."
  ]
];
export const ACTROS_MP4_CAB_FRAME: readonly TechDocument[] = cards.map(([id,title,path,purpose,placement])=>({
 id:'mercedes-actros-mp4-cab-frame-'+id,title:'Actros MP4 · '+title,kind:'truck',audience:'master',
 vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,system:'Кабина и рама · бортовая электроника',
 type:'diagnostics',language:'RU',source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-15',
 warning:'Actros MP4, модель 963, только описанное раздельное исполнение A2 CGW, A7 SCA и A8 SCH. Не переносить на MP3, поздний ASAM или по одному году выпуска.',
 illustratedMaterial:{status:'approved',version:'r1',caption:'Авторская карта расположения TrakSOS. Не схема проводки или распиновка.',path,notes:{purpose,placement,signal:'Обозначения блоков и связи справочные. Номера пинов, предохранителей и контрольные значения не указаны.',checks:'Сверьте модель, маркировку блока и наличие раздельных SCA и SCH. Не подавайте питание на неизвестные выводы.'}},
}));