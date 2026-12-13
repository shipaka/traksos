# Мобильные карты ТехБазы: MAN и Volvo

Вторая партия после #1412: позиции 13–26 визуальной очереди #1409. В исходнике минимум около 5,68 CSS px при ширине 288 px. Карты вынесены отдельно: оригинал не заменяется, каталог и приложение не меняются. Точные исходники указаны по Git blob. В картах только указатели группы, без технических значений, сервисных процедур и подмены исполнений.

![Пример мобильной карты MAN EDC7 / FFR](illustrations/techbase-mobile-20261213b/man-edc7-ffr.svg)

| Архивная ветка | Разделы для навигации |
| --- | --- |
| [MAN · EDC7 / FFR](illustrations/techbase-mobile-20261213b/man-edc7-ffr.svg) | EDC7 · форсунки, ряд 1; EDC7 · форсунки, ряд 2; FFR · сцепление и КПП; FFR · сеть, скорость и EBS; FFR · вспомогательные узлы; Список SPN без FMI |
| [MAN · STONERIDGE](illustrations/techbase-mobile-20261213b/man-stoneridge.svg) | Питание; CAN и BUSOFF; Тахограф TCO; Сообщения блоков; Комбинация приборов; Руль и MFL LIN |
| [MAN · ZBR](illustrations/techbase-mobile-20261213b/man-zbr.svg) | Смазка; Рулевое управление; Замок, сигналы и кабина; Сетевые сообщения; EBS, ECAS и ESP; TYPE · тип источника |
| [VOLVO · АРХИВ I-SHIFT](illustrations/techbase-mobile-20261213b/volvo-archive-gaps.svg) | I-Shift 2009 · MID 130; Селектор 2009 · MID 223; I-Shift C/D · 431-001; EGR, DEF, EGT, EPRV; SCR · RD18-037 |
| [VOLVO · D6B / D16A](illustrations/techbase-mobile-20261213b/volvo-d6b-d16.svg) | D6B · FST 23-104; D6B · связь насоса; D6B/D7C/D10B/D12C; D16A EDC · конфигурация; D16A EDC · скорость; FH16 2010 · записи OPUS |
| [VOLVO · EMS / ECM / ACM](illustrations/techbase-mobile-20261213b/volvo-fuel-ems.svg) | Common Rail · K40914241; Топливный фильтр; ECM · FSB 284-064; ACM · FSB 284-064; EMS · форсунки; EMS · датчики и механизмы |
| [VOLVO · I-SHIFT](illustrations/techbase-mobile-20261213b/volvo-ishift-service.svg) | AMT-F и AMT-D/F; Жгут TECU · справочный; Узлы CCA / CVU; Защита сцепления; IMPACT · позиция и износ; IMPACT · включение передач |
| [VOLVO · HVAC MID 146](illustrations/techbase-mobile-20261213b/volvo-mid146-hvac.svg) | Температура; Заслонки; Кондиционер; Охлаждающая жидкость; Датчик воздуха салона; Питание и связь J1708 |
| [VOLVO · IMMO MID 163](illustrations/techbase-mobile-20261213b/volvo-mid163-immo.svg) | Согласование; Ключ и антенна; Связь; Память |
| [VOLVO · APM MID 185](illustrations/techbase-mobile-20261213b/volvo-mid185-apm.svg) | Стояночный контур; Рабочие контуры; Клапаны; Связь; Питание и температура; ПО и память |
| [VOLVO · TACHO MID 220](illustrations/techbase-mobile-20261213b/volvo-mid220-tacho.svg) | Сеть и питание; Память и калибровка; Сигнал скорости; Органы управления; Карты; События |
| [VOLVO · BBM MID 249](illustrations/techbase-mobile-20261213b/volvo-mid249-bbm.svg) | Педаль; Сеть; Память; Реле и выходы; Отбор мощности; Вход PWM |
| [VOLVO · RECU MID 222](illustrations/techbase-mobile-20261213b/volvo-recu-mid222.svg) | Температура; Давление; Питание; Клапаны; Обмен; ПО и DIEE |
| [VOLVO · VECTRO II / EDC](illustrations/techbase-mobile-20261213b/volvo-vectro-edc.svg) | J1587 · VECTRO II Common; J1587 · D7C и D12B/C; J1587 · отдельный D7C; Blink · D12A; Blink · TD EDC / TD122FS; SID 21 · разные контексты |

**Границы.** У MAN Type не заменяет FMI и SPN без FMI не становится полным кодом. У Volvo разделы архивов J1587/Blink, варианты I-Shift, разные ЭБУ и напряжения не подставляются друг вместо друга. IMMO и тахограф только как общие группы для редактора; схем, параметров и процедур нет. Если модель, версия блока или источник неизвестны, открыть карту для уточнения, не выдавать техданные.

42 локальных Chromium-рендера при 288/320/358 px: минимальная подпись около 13,50 CSS px, обрезаний нет. Команда: `node scripts/review-techbase-mobile-maps-b-20261213.mjs` с установленным Chromium Playwright. [Указатель исходников](illustrations/techbase-mobile-20261213b/index.json). На сайт и Mini не добавлено. Новых технических данных и публикаций — 0.
