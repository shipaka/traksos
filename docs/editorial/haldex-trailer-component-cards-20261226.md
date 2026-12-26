# Haldex: справочные карты агрегатов прицепа, партия r1 (26.12.2026)

Связано с #116 и #432. Исходная проверенная ветка `da86b874446d1adee43b2e4b1c2fdc19b8961048`. Здесь **23 самостоятельные карточки с уникальными заводскими номерами**, русским авторским текстом и тремя функциональными ориентирами для штатного reader. Это не 23 внешние ссылки, но и не 23 отдельные SVG/физические чертежи. 20 значений каталожных характеристик; нет новых DTC и нет новых маршрутов чтения Mini. Сравнение с прежним runtime: существовали общие ссылки на Haldex EB+ Gen3 и TEM, но эти exact-ID карточки отсутствовали. Ранний проект шести физических Haldex-иллюстраций из #116 остаётся HOLD.

## Первичные источники и выбранные факты

- [Gen1], разделы 1M и разнесённый 2M: 810 003 101 и 810 020 001; различие пары ведомый/ведущий и интегрированной сборки.
- [Gen2], 3M system: 820 028 001; отличие комплектной архитектуры 2M+1M от Gen1/Gen3.
- [Gen3 2M variants], 823 008 xxx Standard, суффикс 001; [Fit for fleets 006700150 EN, PDF лист 14, печатные страницы 26–27][brochure14], 823 034 001 Master и 810 023 001 Slave. Страница PDF сверена визуально. Не переносить портовые исполнения или артикулы кабелей по внешнему сходству.
- [Fit for fleets 006700150 EN, PDF лист 7, печатные страницы 12–13][brochure7] визуально проверен: номера 842 005 011, 842 001 011, 842 003 011, 841 001 001 в заводских примерах комплектов 2S/2M, 4S/2M, 6S/3M. [Описание ведомого 4.0][slave4] отдельно. Не переносить полный состав комплекта на любой прицеп; никаких процедур работы с Emergency Override.
- [Diagnostic tools][diag] (англ./[немецкая локализация][diag-de]): 815 018 001, 814 001 601, 814 036 001, 844 511 065, ограничение B337 с мая 2005. CAN-диагностика ISO 7638 не является автоматически SAE J1939; H-CAN 4.0 и старый DIAG не подменяют друг друга.
- [Info Centre описание][info] и [компоненты][info-parts]: 815 041 001 с батареей, 815 046 001 без батареи ADR. [Омологация, PDF лист 10][info-approval] точно различает исполнения. Не делать из сохранённой индикации вывод о новом чтении ЭБУ.
- [CAN Hub компоненты][hub] и [функция и условия][hub-fn], 815 057 001; раздельные режимы ISO 11992 и ограничение программной версии Gen3 E741+.
- [EHS компонент][ehs-part] и [описание][ehs]: 815 030 001, механическая подвеска, отдельный кабельный вариант 814 012 2xx. Не калибровать по карте.
- [TPMS 2.0 компоненты][tpms], 815 058 001 RCU и 042727219 WUS; [006300062 EN, PDF лист 25][tpms-guide] число WUS на RCU. Не переносить на TPMS первого поколения.
- [LWS компоненты][lws-parts] и [функция][lws]: 815 015 101 и 844 361 001 раздельно по поколению; каталожный охват до трёх осей, без вывода об установленной комплектации.
- [Info Point][point], [компонент][point-part]: 815 021 001 (кабель 7 м); роль AUX1 согласно описанию, не физическая распиновка.

## Права, применимость, ограничения

Публичные официальные страницы используются для проверки отдельных технических фактов и номеров, не как лицензия на публикацию руководств. Текст и функциональные ориентиры написаны самостоятельно; OEM PDF, фотографии, таблицы и рисунки не внесены. Ссылки на источники хранятся в каталоге, но штатный reader не передаёт их клиенту. Авторские оригинальные карты не заменяют одобрение конкретной монтажной документации. Полное OEM-переиздание, отдельные физические чертежи, VIN/годы/совместимость с РФ, программирование, актуация и распиновки не заявлены.

В runtime строго `kind:component, vehicleMake:null, applicability:component, part.fit:unverified`, нет автоматических привязок к автомобилям, заказам, DTC или диагностическим профилям. Все 23 карты доступны точному r1 по роли master через штатный каталог компонентов; driver и посторонние роли не видят их. `approved` относится только к авторской справочной форме (редакция r1), не к OEM лицензии, ремонту или проверке мастером на машине. Измерительные пороги, точная геометрия крепления и физическая схема отсутствуют.

[Gen1]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/
[Gen2]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/
[Gen3 2M variants]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/valves/eb-gen3-series/
[brochure14]: https://www.haldex.com/globalassets/europe/61.-documents/haldex/006700150_en.pdf#page=14
[brochure7]: https://www.haldex.com/globalassets/europe/61.-documents/haldex/006700150_en.pdf#page=7
[slave4]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-4.0/description-slave-valve/
[diag]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/diagnostic/diag-tools/
[diag-de]: https://www.haldex.com/de/europe/trailer-application-guide/ebs/diagnostic/diag-tools/
[info]: https://www.haldex.com/sv/europe/trailer-application-guide/ebs/Features/info-centre/
[info-parts]: https://www.haldex.com/sv/europe/trailer-application-guide/ebs/Features/info-centre/components/
[info-approval]: https://www.haldex.com/globalassets/europe/3.-trailer-application-guide/trailer-guide/ebs-system/eb-gen3/type-approval/51720200-r10_all.pdf#page=10
[hub]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/Features/eb-canhub/eb-can-hub-components/
[hub-fn]: https://www.haldex.com/es/europe/trailer-application-guide/ebs/Features/eb-canhub/
[ehs-part]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/Features/ehs/component/
[ehs]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/Features/ehs/
[tpms]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/Features/tpms/tpms-2.0/components/
[tpms-guide]: https://www.haldex.com/globalassets/europe/61.-documents/ebs-system/006300062_en.pdf#page=25
[lws-parts]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/Features/lws/components/
[lws]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/Features/lws/
[point]: https://www.haldex.com/en/europe/trailer-application-guide/ebs/Features/info-point/
[point-part]: https://www.haldex.com/sv/europe/trailer-application-guide/ebs/Features/info-point/component/
