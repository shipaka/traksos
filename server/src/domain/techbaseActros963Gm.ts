import type {TechDocument} from './techbase.ts';

// Reviewed Daimler 04/2014, printed pp.384–387. See editorial #1779 / #1781.
// These positions belong to alternatives, not successive steps or both at once.
type Row={architecture:'SCA'|'single SAM'; module:'GM';position:string;rating_A:number;terminal:string};
const records:readonly {key:string;title:string;symptom:string;checks:string;variants:readonly Row[]}[] = [
  {
    "key": "diagnostics",
    "title": "Диагностический разъём",
    "symptom": "Не включается диагностический прибор",
    "checks": "Сверить питание диагностического разъёма и массу по схеме конкретного VIN; не подавать питание извне на неизвестные контакты.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F9",
        "rating_A": 10,
        "terminal": "30"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F2",
        "rating_A": 10,
        "terminal": "не указана"
      }
    ]
  },
  {
    "key": "brake-1",
    "title": "Тормозная система — питание 30.1",
    "symptom": "Не выходит на связь тормозной блок",
    "checks": "При красном предупреждении не продолжать движение. Проверить обе документированные ветви питания и массу, не заменять блок по одному отсутствию связи.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F1",
        "rating_A": 20,
        "terminal": "30.1"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F1",
        "rating_A": 20,
        "terminal": "30.1"
      }
    ]
  },
  {
    "key": "brake-2",
    "title": "Тормозная система — питание 30.2",
    "symptom": "Ошибка питания тормозного блока",
    "checks": "Проверить номинал и наличие питания в соответствии с заводской процедурой; не перемыкать защиту и не выполнять дорожные испытания с неисправными тормозами.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F30",
        "rating_A": 20,
        "terminal": "30.2"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F37",
        "rating_A": 20,
        "terminal": "30.2"
      }
    ]
  },
  {
    "key": "transmission-1",
    "title": "Управление КПП — питание 30.1",
    "symptom": "КПП не отвечает на диагностику",
    "checks": "Зафиксировать коды и напряжение системы, проверить обе ветви питания КПП по VIN; номер предохранителя не является номером контакта блока.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F29",
        "rating_A": 15,
        "terminal": "30.1"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F15",
        "rating_A": 15,
        "terminal": "30.1"
      }
    ]
  },
  {
    "key": "transmission-2",
    "title": "Управление КПП — питание 30.2",
    "symptom": "КПП периодически теряет связь",
    "checks": "Проверить предохранитель, посадку и следы перегрева в держателе; дальнейшие измерения только по электросхеме конкретного автомобиля.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F37",
        "rating_A": 15,
        "terminal": "30.2"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F39",
        "rating_A": 15,
        "terminal": "30.2"
      }
    ]
  },
  {
    "key": "eapu-30",
    "title": "EAPU — постоянное питание",
    "symptom": "Электронная подготовка воздуха не отвечает",
    "checks": "Не эксплуатировать автомобиль при недостаточном давлении. Проверить питание и ошибки EAPU; электрическая исправность не подтверждает пневматическую. Это отдельное питание клеммы 30, не общая ветвь клеммы 15.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F36",
        "rating_A": 20,
        "terminal": "30"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F7",
        "rating_A": 20,
        "terminal": "30"
      }
    ]
  },
  {
    "key": "eapu-15",
    "title": "EAPU — питание от зажигания",
    "symptom": "EAPU не активируется при включении зажигания",
    "checks": "Ветвь общая с ретардером; у SCA также с гидродинамическим сцеплением при наличии. Проверить цепь по VIN, не считать предохранитель выделенным только EAPU. Линия клеммы 15 общая с ретардером; в SCA таблица указывает также гидродинамическую муфту.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F28",
        "rating_A": 10,
        "terminal": "15"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F41",
        "rating_A": 10,
        "terminal": "15"
      }
    ]
  },
  {
    "key": "drive-30",
    "title": "Управление движением и спидометр",
    "symptom": "Потеря питания системы управления движением",
    "checks": "Проверить обе указанные заводом нагрузки и смежные ошибки, исключить дефект держателя; не подменять код ошибки номером предохранителя.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F4",
        "rating_A": 20,
        "terminal": "30"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F12",
        "rating_A": 20,
        "terminal": "30"
      }
    ]
  },
  {
    "key": "trailer-30",
    "title": "Питание прицепа — клемма 30",
    "symptom": "Нет питания прицепа",
    "checks": "Отличать эту цепь от питания ABS прицепа. Сверить точное подключение и схему розетки; не мостить выводы.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F15",
        "rating_A": 20,
        "terminal": "30"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F26",
        "rating_A": 20,
        "terminal": "30"
      }
    ]
  },
  {
    "key": "trailer-abs-30",
    "title": "ABS прицепа — постоянное питание",
    "symptom": "Нет питания ABS прицепа",
    "checks": "Не спутать single SAM F16, относящийся к клемме 15 и номиналу 10 А. Проверить маркировку и схему; при неисправности тормозов не выезжать.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F16",
        "rating_A": 20,
        "terminal": "30"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F25",
        "rating_A": 20,
        "terminal": "30"
      }
    ]
  },
  {
    "key": "trailer-stop",
    "title": "Стоп-сигналы прицепа",
    "symptom": "Не работают стоп-сигналы прицепа",
    "checks": "В single SAM в строке также стоп-сигналы надстройки. Не переносить 20 А на SCA; проверить штатную таблицу, не увеличивать номинал. В single SAM эта ветвь также защищает стоп-сигнал надстройки по заводской таблице.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F31",
        "rating_A": 15,
        "terminal": "не указана"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F10",
        "rating_A": 20,
        "terminal": "не указана"
      }
    ]
  },
  {
    "key": "blower",
    "title": "Вентилятор кабины",
    "symptom": "Нет обдува кабины",
    "checks": "В SCA строка также включает дополнительный кондиционер. Проверить питание и наличие перегрева держателя; дальнейшая проверка вентилятора по исполнению.",
    "variants": [
      {
        "architecture": "SCA",
        "module": "GM",
        "position": "F6",
        "rating_A": 25,
        "terminal": "не указана"
      },
      {
        "architecture": "single SAM",
        "module": "GM",
        "position": "F35",
        "rating_A": 25,
        "terminal": "не указана"
      }
    ]
  }
];

export const ACTROS_963_GM: readonly TechDocument[] = records.map(c=>({
  id:'actros-963-gm-2014-'+c.key,
  title:'Actros 963 · GM: '+c.title,
  kind:'truck',audience:'master',vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,
  componentMake:null,system:'Электрооборудование · предохранители GM',type:'diagnostics',
  language:'RU',source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-15',
  warning:'Только Actros BM963 при совпадении держателя и схемы с руководством 04/2014; по одному году не выбирать. Сначала сверьте комплектацию и таблицу на внутренней стороне крышки.',
  materialStructure:{version:'r1',block:{id:'actros-gm',label:'Базовый модуль GM'},component:{id:'actros-gm-'+c.key,label:c.title},coverage:{location:'confirmed',diagram:'physical',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:'actros-963-gm-carrier',
    caption:'Одна физическая зона GM в главном держателе. Не номера гнёзд, схема проводки или расположение держателя в кабине.',
    path:['Главный держатель','GM между реле A32 и A31','Сверьте таблицу на крышке'],
    notes:{purpose:'Цепь защиты: '+c.title+'. Повод проверить: '+c.symptom,placement:'В главном держателе GM расположен между блоками реле A32 и A31. Рисунок в ориентации руководства, не сторона кабины.',
      signal:'SCA и single SAM — альтернативы, а не две позиции для поиска сразу. Клемма из таблицы не является контактом разъёма.',
      checks:c.checks+' Выключите потребители и зажигание перед заменой. Не повышайте номинал защиты.'},
    gmFuses:c.variants.map(({architecture,position,rating_A,terminal})=>({architecture,position,ratingA:rating_A,terminal:terminal==='не указана'?null:terminal})),
  },
}));
