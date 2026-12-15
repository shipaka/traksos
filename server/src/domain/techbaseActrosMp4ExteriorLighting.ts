import type { TechDocument } from './techbase.ts';
const cards: ReadonlyArray<[string,string,[string,string,string],string,string]> = [
  [
    "headlamps",
    "E5/E6 · основные передние фары",
    [
      "Передняя часть тягача",
      "Слева E5 · справа E6",
      "Функции переднего света · A7 SCA"
    ],
    "E5 и E6 — основные фары, соответственно левый и правый блок по ходу движения. Не путать с отдельными блоками противотуманного света и ДХО E50/E51.",
    "Логика переднего света относится к A7 SCA; это не подтверждение прямого провода или неисправности самого блока."
  ],
  [
    "fog-drl",
    "E50/E51 · передние противотуманные фары и ДХО",
    [
      "Передняя часть тягача",
      "Слева E50 · справа E51",
      "Функции переднего света · A7 SCA"
    ],
    "E50 слева и E51 справа — узлы переднего противотуманного света и дневных ходовых огней. В листе противотуманная функция отдельно отмечена E50e1/E51e1.",
    "Не считать обозначение E50/E51 типом лампы или каталожным номером. Фактическое исполнение узла нужно сверять отдельно."
  ],
  [
    "rear-lamp-units",
    "E3/E4 · задние фонари тягача",
    [
      "Задняя часть тягача",
      "Слева E3 · справа E4",
      "Контроль задних фонарей · A8 SCH"
    ],
    "E3 и E4 — левая и правая задние фонарные сборки тягача, а не фонари прицепа.",
    "В описанном варианте A8 SCH включает и контролирует задние фонари. По одной лампе нельзя автоматически заключать, что неисправен A8."
  ],
  [
    "side-markers",
    "E10/E11 · первое боковое габаритное световое устройство",
    [
      "Шасси тягача",
      "Слева E10 · справа E11",
      "Контроль бокового света · A8 SCH"
    ],
    "E10 — боковой габаритный фонарь №1 слева, E11 — №1 справа. Не путать с задними сборками E3/E4 и не распространять обозначения на все боковые фонари.",
    "A8 SCH включает и контролирует эти два обозначенных огня. Точное положение кронштейна по колёсной базе не установлено."
  ]
];
export const ACTROS_MP4_EXTERIOR_LIGHTING: readonly TechDocument[] = cards.map(([id,title,path,placement,signal])=>({
 id:'mercedes-actros-mp4-exterior-lighting-'+id,title:'Actros MP4 · '+title,kind:'truck',audience:'master',
 vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,system:'Электрика · наружное освещение',
 type:'diagnostics',language:'RU',source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-15',
 warning:'Actros MP4, модель 963, только описанное исполнение с раздельными A7 SCA и A8 SCH. Не переносить на MP3, поздний ASAM или по одному году выпуска.',
 illustratedMaterial:{status:'approved',version:'r1',...(id==='headlamps'?{placementSketch:'actros-body-light-head' as const}:id==='fog-drl'?{placementSketch:'actros-body-light-fog' as const}:id==='rear-lamp-units'?{placementSketch:'actros-body-light-rear' as const}:id==='side-markers'?{placementSketch:'actros-body-light-side' as const}:{}),caption:'Авторская карта ориентиров TrakSOS. Не схема проводки или распиновка.',path,notes:{purpose:'Помогает отличить обозначенные световые узлы по стороне и назначению.',placement,signal,checks:'Сверьте сторону по ходу движения, какой огонь не работает и маркировку. Карта не указывает пины, номиналы или тип лампы.'}},
}));