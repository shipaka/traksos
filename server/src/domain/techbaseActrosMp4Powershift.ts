import type { TechDocument } from './techbase.ts';

const applicability = 'Только Actros MP4 (модель 963) с КПП семейства 715 и кодом G5G (PowerShift 3). По одному 2013 году исполнение не выбирать: заводские схемы до 31.05.2013 и с 01.06.2013 различаются; с июня сверяйте Wabco/Festo по маркировке.';
const cards: ReadonlyArray<{key: string; title: string; path: [string, string, string]; notes: {purpose: string; placement: string; signal: string; checks: string}}> = [
  {
    "key": "a5-tcm",
    "title": "A5 TCM · блок коробки и разъёмы X1/X2",
    "path": [
      "КПП 715 · левая сторона корпуса",
      "A5 TCM на позиционере Y900",
      "X1 — автомобиль / X2 — КПП"
    ],
    "notes": {
      "purpose": "A5 обменивается данными для переключений с CPC A3 по сети силового агрегата CAN 4.",
      "placement": "Блок A5 закреплён на позиционере Y900 на левой стороне корпуса КПП.",
      "signal": "A5 X1 — соединение с автомобилем, A5 X2 — с коробкой. Это назначение разъёмов, а не распиновка или маршрут жгута.",
      "checks": "Сверьте маркировку коробки и блока. При потере связи сохраните диагностику A5 и CPC, если они отвечают. Не переносите схемы с другого исполнения."
    }
  },
  {
    "key": "y900-positioner",
    "title": "Y900 · позиционер коробки и датчики хода",
    "path": [
      "Левая сторона корпуса КПП 715",
      "Позиционер Y900 · рядом с A5",
      "Датчики хода b1 / b2 / b3"
    ],
    "notes": {
      "purpose": "Y900 приводит в движение механизм переключения. A5 использует сигналы его внутренних датчиков хода.",
      "placement": "Позиционер Y900 находится на левой стороне корпуса, на нём установлен A5. Это узел на коробке, не подрулевой переключатель.",
      "signal": "Y900 b1 — ход делителя; b2 — ход цилиндра включения передачи; b3 — ход цилиндра выбора ряда. Номера выводов, давление и контрольные значения не указаны.",
      "checks": "Перед подбором схемы и детали уточните дату производства и маркировку позиционера. Не запускайте принудительное переключение по этой карте."
    }
  },
  {
    "key": "b505-oil-temperature",
    "title": "B505 · датчик температуры масла КПП",
    "path": [
      "КПП 715 · средняя часть корпуса слева",
      "B505 · 3-контактный разъём",
      "NTC → показание температуры в A5"
    ],
    "notes": {
      "purpose": "A5 определяет температуру масла КПП по сигналу датчика B505.",
      "placement": "Датчик ввёрнут в среднюю часть корпуса коробки с левой стороны.",
      "signal": "Чувствительный элемент NTC: при нагреве сопротивление падает. В руководстве указан 3-контактный разъём; назначение контактов и таблица сопротивлений в эту карту не включены.",
      "checks": "При жалобе на показания сначала сверьте маркировку и сохраните текущее значение температуры и коды A5. Не подавайте питание на неизвестные контакты."
    }
  }
];

const sketches = {
  'a5-tcm':'actros-963-715-a5',
  'y900-positioner':'actros-963-715-y900',
  'b505-oil-temperature':'actros-963-715-b505',
} as const;
function placementSketch(key:string){
  return Object.prototype.hasOwnProperty.call(sketches,key)?sketches[key as keyof typeof sketches]:undefined;
}

export const ACTROS_MP4_POWERSHIFT: readonly TechDocument[] = cards.map(({key, title, path, notes}) => ({
  id: 'mercedes-actros-mp4-powershift-' + key,
  title: 'Actros MP4 · ' + title,
  kind: 'truck', audience: 'master', vehicleMake: 'Mercedes-Benz', models: ['Actros MP4'], modelYearFrom: 2011,
  componentMake: null, system: 'КПП 715 · PowerShift 3', type: 'diagnostics', language: 'RU',
  source: 'Документация производителя', access: 'open', applicability: 'model', reviewedOn: '2026-12-15',
  warning: applicability,
  catalogFolder: {brand:'mercedes',series:'actros-mp4',system:'transmission',block:'tcm',
    subtype:key==='a5-tcm'?'controllers':key==='y900-positioner'?'actuators':'sensors'},
  ...(key==='b505-oil-temperature'?{materialParameters:{version:'r1',rows:[
    {label:'Разъём B505',value:'3',unit:'конт.',condition:'Датчик B505 на указанной КПП 715; назначение контактов не подтверждено.'},
  ]}}:{}),
  illustratedMaterial: {status: 'approved', version: 'r1', placementSketch:placementSketch(key), caption: 'Авторская карта расположения и связей TrakSOS. Не схема проводки или распиновка.', path, notes},
}));
