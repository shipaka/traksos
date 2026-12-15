import type { TechDocument } from './techbase.ts';
const cards: ReadonlyArray<[string,string,[string,string,string],string,string]> = [
  [
    "a1-icuc",
    "A1 ICUC · приборная панель",
    [
      "Панель приборов · сторона водителя",
      "A1 ICUC · комбинация приборов",
      "p1 — экран / p2 — скорость"
    ],
    "В панели приборов со стороны водителя. В показанном исполнении p1 — центральный многофункциональный экран, p2 — указатель скорости, p5 — тахометр.",
    "Завод различает J1A (10,4 см), J1B (10,4 см с дополнительными дисплеями), J1E (12,7 см с дополнительными дисплеями) и J1C (12,7 см с видеовходом). Не считать дополнительные дисплеи обязательными."
  ]
];
export const ACTROS_MP4_CABIN_INTERFACE: readonly TechDocument[] = cards.map(([id,title,path,placement,signal])=>({
 id:'mercedes-actros-mp4-cabin-interface-'+id,title:'Actros MP4 · '+title,kind:'truck',audience:'master',
 vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,system:'Кабина · приборы и панели кнопок',
 type:'diagnostics',language:'RU',source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-15',
 warning:'Actros MP4, модель 963, только описанная приборная панель ICUC/MSF и установленные опции. Не переносить на MP3, позднюю панель или по одному году выпуска.',
 illustratedMaterial:{status:'approved',version:'r1',...(id==='a1-icuc'?{placementSketch:'actros-early-963-icuc' as const}:{}),caption:'Авторская карта идентификации TrakSOS. Не схема проводки или инструкция перестановки кнопок.',path,notes:{purpose:'Помогает отличить указанные блоки кабины и их назначение.',placement,signal,checks:'Сверьте маркировку, оснащение и тип панели. Карта не указывает пины, подключение или разборку.'}},
}));