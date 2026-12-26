import type {TechDocument} from './techbase.ts';
// Selected factual references; original functional maps, no inference of fitment.
type Param={label:string;value:string;unit:string;condition:string};
type Entry={key:string;family:string;title:string;url:string;locator:string;group:string;purpose:string;placement:string;signal:string;checks:string;path:[string,string,string];parameters:Param[]};
const entries:readonly Entry[]=[
  {
    "key": "aat23",
    "family": "INTRAAX AAT 23K",
    "title": "INTRAAX AAT 23K — идентификация и раздельные номиналы",
    "url": "https://www.hendrickson-intl.com/products/intraax/intraax-aat",
    "locator": "AAT, Specifications; выбранная строка AA230T",
    "group": "INTRAAX",
    "purpose": "На этой модели индексы подвески и балки совпадают. Верхний монтаж отличает семейство AAT от низкопрофильного AANL.",
    "placement": "Верхнеустановленный узел подвески, балки и тормозов; конкретная рама не определена.",
    "signal": "Прежнее обозначение AA230T. Границы высоты — не список допустимых промежуточных установок.",
    "checks": "Сверить маркировку, отдельные рейтинги шин, колёс и тормозов; не выбирать детали по одному индексу.",
    "path": [
      "AA230T · идентификация",
      "Номиналы узла и оси",
      "Сверка с табличкой"
    ],
    "parameters": [
      {
        "label": "Номинал подвески",
        "value": "23000",
        "unit": "lb",
        "condition": "На одну ось, по каталогу"
      },
      {
        "label": "Номинал конструкции оси",
        "value": "23000",
        "unit": "lb",
        "condition": "Не рейтинг колёс и тормозов"
      },
      {
        "label": "Границы RH",
        "value": "13,5–19",
        "unit": "in",
        "condition": "Дискретные варианты по OEM, не допуск"
      }
    ]
  },
  {
    "key": "aat25",
    "family": "INTRAAX AAT 25K",
    "title": "INTRAAX AAT 25K — идентификация и раздельные номиналы",
    "url": "https://www.hendrickson-intl.com/products/intraax/intraax-aat",
    "locator": "AAT, Specifications; выбранная строка AA250T",
    "group": "INTRAAX",
    "purpose": "Совпадение номиналов подвески и балки не означает одинаковые колёса или тормоза у всех вариантов.",
    "placement": "Верхнеустановленный узел подвески, балки и тормозов; конкретная рама не определена.",
    "signal": "Прежнее обозначение AA250T. Границы высоты — не список допустимых промежуточных установок.",
    "checks": "Сверить маркировку, отдельные рейтинги шин, колёс и тормозов; не выбирать детали по одному индексу.",
    "path": [
      "AA250T · идентификация",
      "Номиналы узла и оси",
      "Сверка с табличкой"
    ],
    "parameters": [
      {
        "label": "Номинал подвески",
        "value": "25000",
        "unit": "lb",
        "condition": "На одну ось, по каталогу"
      },
      {
        "label": "Номинал конструкции оси",
        "value": "25000",
        "unit": "lb",
        "condition": "Не рейтинг колёс и тормозов"
      },
      {
        "label": "Границы RH",
        "value": "13,5–19",
        "unit": "in",
        "condition": "Дискретные варианты по OEM, не допуск"
      }
    ]
  },
  {
    "key": "aat30",
    "family": "INTRAAX AAT 30K",
    "title": "INTRAAX AAT 30K — идентификация и раздельные номиналы",
    "url": "https://www.hendrickson-intl.com/products/intraax/intraax-aat",
    "locator": "AAT, Specifications; выбранная строка AA300T",
    "group": "INTRAAX",
    "purpose": "Индекс 30K относится к подвеске: номинал конструкции оси меньше. Не использовать цифру 30K для оценки разрешённой нагрузки.",
    "placement": "Верхнеустановленный узел подвески, балки и тормозов; конкретная рама не определена.",
    "signal": "Прежнее обозначение AA300T. Границы высоты — не список допустимых промежуточных установок.",
    "checks": "Сверить маркировку, отдельные рейтинги шин, колёс и тормозов; не выбирать детали по одному индексу.",
    "path": [
      "AA300T · идентификация",
      "Номиналы узла и оси",
      "Сверка с табличкой"
    ],
    "parameters": [
      {
        "label": "Номинал подвески",
        "value": "30000",
        "unit": "lb",
        "condition": "На одну ось, по каталогу"
      },
      {
        "label": "Номинал конструкции оси",
        "value": "25000",
        "unit": "lb",
        "condition": "Не рейтинг колёс и тормозов"
      },
      {
        "label": "Границы RH",
        "value": "13,5–19",
        "unit": "in",
        "condition": "Дискретные варианты по OEM, не допуск"
      }
    ]
  },
  {
    "key": "aanl23",
    "family": "INTRAAX AANL 23K",
    "title": "AANL 23K — низкая подъёмная подвеска",
    "url": "https://www.hendrickson-intl.com/products/intraax/intraax-aanl",
    "locator": "AANL, Features / Specifications",
    "group": "INTRAAX",
    "purpose": "Подъёмный низкопрофильный вариант со штатной осью LDA. Отличается от AAT конструкцией и диапазоном рабочих высот.",
    "placement": "Конкретный узел полуприцепа с низкой монтажной высотой.",
    "signal": "Номинал подвески 23K не доказывает наличия механизма подъёма или его управления на конкретном автомобиле.",
    "checks": "Сверить комплектацию и установочную высоту по табличке и OEM.",
    "path": [
      "AANL 23K · низкий профиль",
      "Ось LDA / пневмоподвеска",
      "Проверка комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал подвески",
        "value": "23000",
        "unit": "lb",
        "condition": "На ось, каталог AANL"
      },
      {
        "label": "Границы RH",
        "value": "6,5–17",
        "unit": "in",
        "condition": "Только выбранные заводские высоты"
      }
    ]
  },
  {
    "key": "hkant23",
    "family": "VANTRAAX HKANT 23K",
    "title": "HKANT 23K — одноосный сдвижной модуль",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkant-23k",
    "locator": "VANTRAAX HKANT 23K, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Одноосный сдвижной модуль. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKANT 23K",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "23000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "16, 17",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      }
    ]
  },
  {
    "key": "hkanl23",
    "family": "VANTRAAX HKANL 23K",
    "title": "HKANL 23K — подъёмный одноосный модуль с увеличенным ходом вверх",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkanl-23k",
    "locator": "VANTRAAX HKANL 23K, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Подъёмный одноосный модуль с увеличенным ходом вверх. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKANL 23K",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "23000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "17",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      }
    ]
  },
  {
    "key": "hkant40",
    "family": "VANTRAAX HKANT 40K",
    "title": "HKANT 40K — двухосный модуль для фургонов и рефрижераторов",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkant-40k",
    "locator": "VANTRAAX HKANT 40K, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Двухосный модуль для фургонов и рефрижераторов. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKANT 40K",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "40000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "16, 17",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      },
      {
        "label": "Расстояние осей",
        "value": "49",
        "unit": "in",
        "condition": "По выбранной строке каталога"
      }
    ]
  },
  {
    "key": "hkant46wide",
    "family": "VANTRAAX HKANT 46K Widespread",
    "title": "HKANT 46K Widespread — двухосный широкоразнесённый модуль",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkant-46k-widespread",
    "locator": "VANTRAAX HKANT 46K Widespread, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Двухосный широкоразнесённый модуль. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKANT 46K Widespread",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "46000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "16, 17",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      },
      {
        "label": "Расстояние осей",
        "value": "121",
        "unit": "in",
        "condition": "По выбранной строке каталога"
      }
    ]
  },
  {
    "key": "hkat50",
    "family": "VANTRAAX HKAT 50K",
    "title": "HKAT 50K — усиленная двухосная конструкция",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkat-50k-slider",
    "locator": "VANTRAAX HKAT 50K, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Усиленная двухосная конструкция. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKAT 50K",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "50000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "16–19",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      },
      {
        "label": "Расстояние осей",
        "value": "49",
        "unit": "in",
        "condition": "По выбранной строке каталога"
      }
    ]
  },
  {
    "key": "hkant69",
    "family": "VANTRAAX HKANT 69K23",
    "title": "HKANT 69K23 — трёхосный модуль с дополнительным вариантом 49 in",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkant-tridem-69k23-hkat-69k25",
    "locator": "VANTRAAX HKANT 69K23, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Трёхосный модуль с дополнительным вариантом 49 in. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKANT 69K23",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "69000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "16–18",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      },
      {
        "label": "Расстояние осей",
        "value": "49, 60, 72",
        "unit": "in",
        "condition": "По выбранной строке каталога"
      }
    ]
  },
  {
    "key": "hkat69",
    "family": "VANTRAAX HKAT 69K25",
    "title": "HKAT 69K25 — трёхосный модуль без варианта 49 in в опубликованной строке",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkant-tridem-69k23-hkat-69k25",
    "locator": "VANTRAAX HKAT 69K25, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Трёхосный модуль без варианта 49 in в опубликованной строке. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKAT 69K25",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "69000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "16–18",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      },
      {
        "label": "Расстояние осей",
        "value": "60, 72",
        "unit": "in",
        "condition": "По выбранной строке каталога"
      }
    ]
  },
  {
    "key": "hkarl46",
    "family": "VANTRAAX HKARL 46K",
    "title": "HKARL 46K — двухосный модуль с отсеком для рампы",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkarl-46k-ramp-ready",
    "locator": "VANTRAAX HKARL 46K, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Двухосный модуль с отсеком для рампы. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKARL 46K",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "46000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "9–12",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      },
      {
        "label": "Расстояние осей",
        "value": "49",
        "unit": "in",
        "condition": "По выбранной строке каталога"
      }
    ]
  },
  {
    "key": "hkal46",
    "family": "VANTRAAX HKAL 46K",
    "title": "HKAL 46K — низкопрофильный двухосный модуль для пониженной рамы",
    "url": "https://www.hendrickson-intl.com/products/vantraax/vantraax-hkal-46k",
    "locator": "VANTRAAX HKAL 46K, описание и Specifications",
    "group": "VANTRAAX",
    "purpose": "Низкопрофильный двухосный модуль для пониженной рамы. Сдвижная тележка объединяет подвески и оси с рамой slider.",
    "placement": "Расположение внутри модуля тележки, не физическая монтажная карта.",
    "signal": "Номинал относится ко всей системе, а не к каждой оси. RH — высота подвески, не тележки целиком.",
    "checks": "Сверить число осей, маркировку и конструкцию основания. Не делать вывод о разрешённой нагрузке или применимости в РФ.",
    "path": [
      "HKAL 46K",
      "Тележка и подвески",
      "Различение комплектации"
    ],
    "parameters": [
      {
        "label": "Номинал системы",
        "value": "46000",
        "unit": "lb",
        "condition": "Суммарный номинал модуля; не на ось"
      },
      {
        "label": "RH подвески",
        "value": "10, 11",
        "unit": "in",
        "condition": "Дискретные варианты OEM; не общая высота"
      },
      {
        "label": "Расстояние осей",
        "value": "49",
        "unit": "in",
        "condition": "По выбранной строке каталога"
      }
    ]
  },
  {
    "key": "ride-height",
    "family": "INTRAAX / VANTRAAX",
    "title": "RH — от плоскости крепления до центра оси",
    "url": "https://micro.hendrickson-intl.com/Tech-Tips/l459.aspx",
    "locator": "L459 Rev D, март 2016, с. 2, Fig. 6",
    "group": "Высота и маркировка",
    "purpose": "Рабочая высота определяется между центром оси и нижней плоскостью крепления подвески, при наличии воздуха в пневморессорах.",
    "placement": "Нижняя поверхность рамы либо slider и ось с клапаном высоты.",
    "signal": "Высота до грунта или до верхней поверхности шины — иной размер.",
    "checks": "Фиксировать проектную RH по табличке; проверка и регулировка только по штатной процедуре специалистом.",
    "path": [
      "Плоскость крепления",
      "Центр оси с HCV",
      "Проектная RH"
    ],
    "parameters": []
  },
  {
    "key": "axle-tag",
    "family": "INTRAAX",
    "title": "Буквы L и S на табличке оси",
    "url": "https://micro.hendrickson-intl.com/Tech-Tips/l459.aspx",
    "locator": "L459 Rev D, март 2016, с. 4–5, Fig. 10",
    "group": "Высота и маркировка",
    "purpose": "Руководство различает LDA (L) и пятидюймовую ось (S). Для описанных старых табличек без буквы указан прежний пятидюймовый тип.",
    "placement": "Идентификационная табличка подвески; конкретная позиция на раме не подтверждена.",
    "signal": "Буква относится к описанной системе маркировки, не к произвольной маркировке всех поколений.",
    "checks": "Сверить фактическую табличку и полное обозначение. Не заказывать балку по одной букве.",
    "path": [
      "Табличка подвески",
      "LDA / ось 5 in",
      "Сверка полного типа"
    ],
    "parameters": []
  },
  {
    "key": "kingpin-height",
    "family": "INTRAAX / VANTRAAX",
    "title": "Проектная высота шкворня и RH — разные величины",
    "url": "https://micro.hendrickson-intl.com/Tech-Tips/l459.aspx",
    "locator": "L459 Rev D, март 2016, с. 2, Fig. 4–6",
    "group": "Высота и маркировка",
    "purpose": "Высота шкворня определяется проектными данными прицепа, независимо от номинала подвески. Несогласованная высота седла мешает корректной оценке положения рамы.",
    "placement": "Опорная плита шкворня и монтажная поверхность подвески.",
    "signal": "Не считать седельную высоту заменой RH.",
    "checks": "Передать сведения о проектной высоте производителю/специалисту; не регулировать на основании этой карты.",
    "path": [
      "Проектная высота шкворня",
      "Положение рамы",
      "Отдельная оценка RH"
    ],
    "parameters": []
  },
  {
    "key": "halftraax",
    "family": "INTRAAX / VANTRAAX",
    "title": "HALFTRAAX — границы комплекта замены",
    "url": "https://www.hendrickson-intl.com/getattachment/95e17a13-c783-4bf0-af1b-093638ef58e0/L533.pdf",
    "locator": "L533 Rev D, ноябрь 2023, с. 2, Introduction",
    "group": "Комплектующие",
    "purpose": "HALFTRAAX (HTRAAX) — сменный сварной узел балки и рычагов. Тормоза, ступичные узлы RTR и TIREMAAX зависят от заказа.",
    "placement": "Для исходных конфигураций INTRAAX/VANTRAAX в пределах указанного руководства.",
    "signal": "Амортизаторы, пневморессоры и кронштейны рамы не входят в описанный комплект.",
    "checks": "Проверять исходное обозначение и состав заказа; карта не является инструкцией по замене.",
    "path": [
      "Исходный узел балки",
      "HALFTRAAX · комплект",
      "Отдельные элементы"
    ],
    "parameters": []
  },
  {
    "key": "zmd",
    "family": "INTRAAX / VANTRAAX",
    "title": "ZMD — демпфирование внутри пневморессоры",
    "url": "https://www.hendrickson-intl.com/products/zmd/zmd-zero-maintenance-damping",
    "locator": "ZMD, описание функции и Specifications",
    "group": "Комплектующие",
    "purpose": "В варианте ZMD демпфирование достигается обменом воздуха между частями пневморессоры. Это не признак отсутствующего обычного амортизатора в любой подвеске.",
    "placement": "Только модели с подтверждённой опцией ZMD.",
    "signal": "В INTRAAX и VANTRAAX это опция отдельных конфигураций, а не стандарт всей линейки.",
    "checks": "Проверить наличие заводской опции; не удалять амортизатор и не менять конструкцию.",
    "path": [
      "Пневморессора ZMD",
      "Перемещение воздуха",
      "Демпфирование"
    ],
    "parameters": []
  },
  {
    "key": "quik-align",
    "family": "INTRAAX AAT / AANL",
    "title": "QUIK-ALIGN — назначение узла выравнивания",
    "url": "https://www.hendrickson-intl.com/products/intraax/intraax-aanl",
    "locator": "AANL, Features and Benefits / Low Maintenance",
    "group": "Комплектующие",
    "purpose": "QUIK-ALIGN предназначен для корректировки взаимного положения осей без сварки. Это отдельная механическая функция, не клапан высоты.",
    "placement": "Шарнирная зона подвески; точные детали и крепёж не определены.",
    "signal": "Не выводить геометрию, затяжку или порядок регулировки из названия.",
    "checks": "Идентифицировать установленную систему и использовать актуальную OEM инструкцию у специалиста.",
    "path": [
      "Продольный рычаг",
      "QUIK-ALIGN · геометрия",
      "Согласование осей"
    ],
    "parameters": []
  },
  {
    "key": "camtube",
    "family": "INTRAAX AAT / AANL",
    "title": "Cam Tube — опора привода S-cam",
    "url": "https://www.hendrickson-intl.com/products/intraax/intraax-aat",
    "locator": "AAT, Features / Responsive and Consistent Stopping Power",
    "group": "Комплектующие",
    "purpose": "Конструкция Cam Tube поддерживает геометрию S-образного кулака в описанной барабанной тормозной системе. Она не характеризует тормозные компоненты дискового варианта.",
    "placement": "Механический привод барабанного тормоза; конкретный монтаж не подтверждён.",
    "signal": "Название узла не означает отдельный электронный блок или код ошибки.",
    "checks": "Сверить тип тормоза и заводское руководство; не использовать карту для ремонта тормозов.",
    "path": [
      "Привод барабанного тормоза",
      "Cam Tube / S-cam",
      "Механическая передача"
    ],
    "parameters": []
  }
];
export const HENDRICKSON_TRAILER_SUSPENSION:readonly TechDocument[]=entries.map(e=>{
 const id='hendrickson-trailer-'+e.key;
 return {id,title:'Hendrickson · '+e.title,audience:'master',kind:'component',vehicleMake:null,componentMake:'Hendrickson',models:[e.family],system:e.group,type:'maintenance',language:'RU',source:'Hendrickson OEM, '+e.locator,url:e.url,access:'open',applicability:'component',reviewedOn:'2026-12-26',warning:'Справочно: только описанный компонент и редакция источника. Применимость по России, VIN, годам и конкретным шасси не подтверждена. Не использовать для оценки разрешённой нагрузки или самостоятельного ремонта.',
 catalogSearchAliases:[e.family,e.title],
 materialStructure:{version:'r1',block:{id:'hendrickson-trailer-'+(e.group==='INTRAAX'?'intraax':e.group==='VANTRAAX'?'vantraax':e.group==='Комплектующие'?'components':'height'),label:e.group},component:{id,label:e.title},coverage:{location:'unconfirmed',diagram:'functional',parameters:e.parameters.length?'confirmed':'unconfirmed'}},
 ...(e.parameters.length?{materialParameters:{version:'r1',rows:e.parameters}}:{}),
 illustratedMaterial:{status:'approved',version:'r1',caption:'Авторская функциональная карта TrakSOS. Не заводская схема, установочный чертёж, инструкция по ремонту или подтверждение применимости.',path:e.path,notes:{purpose:e.purpose,placement:e.placement,signal:e.signal,checks:e.checks}}};
});
