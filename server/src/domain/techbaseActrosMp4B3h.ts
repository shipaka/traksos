import type { TechDocument } from './techbase.ts';
const cards: ReadonlyArray<[string,string,[string,string,string],string,string]> = [
  [
    "a11-rcm",
    "A11 RCM · блок водяного ретардера",
    [
      "Вторичный водяной ретардер B3H",
      "Задняя часть корпуса ретардера",
      "A11 RCM · блок управления"
    ],
    "A11 — блок управления вторичным водяным ретардером; отличайте от A5 коробки и A10 тормозной системы.",
    "На задней части самого ретардера B3H. Сторона автомобиля и доступ снаружи не выводятся из ракурса заводского фото."
  ],
  [
    "b933-temperature",
    "B933 · датчик температуры ретардера",
    [
      "Вторичный водяной ретардер B3H",
      "Охлаждающая жидкость на возврате",
      "B933 → данные для A11"
    ],
    "A11 получает от B933 температуру жидкости, возвращаемой из ретардера в контур двигателя. Это не датчик температуры масла КПП B505 и не общий датчик двигателя.",
    "Завод показывает B933 на ретардере. Точное посадочное место, сторону и порядок доступа эта карта не подтверждает."
  ]
];
export const ACTROS_MP4_B3H: readonly TechDocument[] = cards.map(([id,title,path,purpose,placement])=>({
 id:'mercedes-actros-mp4-b3h-'+id,title:'Actros MP4 · '+title,kind:'truck',audience:'master',
 vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,system:'Ретардер · вторичный водяной B3H',
 type:'diagnostics',language:'RU',source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-15',
 warning:'Actros MP4, модель 963, только вторичный водяной ретардер B3H. Не переносить на MP3, Voith или другие исполнения по одному году выпуска.',
 illustratedMaterial:{status:'approved',version:'r1',caption:'Авторская карта идентификации TrakSOS. Не схема трубок, проводки или инструкция проверки.',path,notes:{purpose,placement,signal:'Только функция и обозначения элементов; без пинов, контрольных норм и активных процедур.',checks:'Сверьте код B3H и маркировку. Не разъединяйте линии и не проверяйте работу ретардера по этой карте.'}},
}));