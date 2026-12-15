import type { TechDocument } from './techbase.ts';
const cards: ReadonlyArray<[string,string,[string,string,string],string,string]> = [
  [
    "a12b-panel",
    "A12b · блок управления климатом кабины",
    [
      "Кабина · панель приборов",
      "Справа от рулевого колеса",
      "A12b · панель климата"
    ],
    "Блок регулирует подачу, распределение и температуру воздуха. Заводской лист относится к описанным опциям D6G, D6H, D6M, D6N, D6I; конкретные кнопки зависят от комплектации.",
    "В панели приборов справа от руля по заводскому описанию. Не переносить положение на неподтверждённую панель или климат по одному году."
  ],
  [
    "b929-evaporator",
    "B929 · температура испарителя",
    [
      "Корпус климатического блока",
      "Слева под испарителем",
      "B929 · датчик температуры"
    ],
    "A12b получает данные о температуре испарителя от B929. Это не датчик температуры кабины и не датчик давления хладагента.",
    "На левой стороне блока вентилятора отопителя, ниже испарителя. Ориентир заводской, карта не описывает разборку."
  ]
];
export const ACTROS_MP4_HVAC: readonly TechDocument[] = cards.map(([id,title,path,purpose,placement])=>({
 id:'mercedes-actros-mp4-hvac-'+id,title:'Actros MP4 · '+title,kind:'truck',audience:'master',
 vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,system:'Кабина · климат и вентиляция',
 type:'diagnostics',language:'RU',source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-15',
 warning:'Actros MP4, модель 963, только описанное исполнение с A12b. Сверьте опцию и маркировку. Год выпуска не подтверждает комплектацию.',
 illustratedMaterial:{status:'approved',version:'r1',...(id==='a12b-panel'?{placementSketch:'actros-body-climate-panel' as const}:id==='b929-evaporator'?{placementSketch:'actros-body-climate-evap' as const}:{}),caption:'Авторская карта ориентиров TrakSOS. Не схема проводки или инструкция обслуживания.',path,notes:{purpose,placement,signal:'Функции описаны без распиновки, электрических параметров и сведений о заправке.',checks:'Сверьте установленный блок и сохраните доступные коды до очистки. Не вскрывайте контур кондиционера по этой карте.'}},
}));