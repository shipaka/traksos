# Справочные блоки КПП и коды Eaton — 30.11.2026

12 новых артикулов: 8 Allison (заводской SIL 14-TR-21, стр. 2, изображение проверено), 4 ZF/WABCO (вторичные данные). Номера базовых TCM не определяют калибровку. Не назначать замену или протокол по артикулу.

| Изготовитель | Номер | Семейство | Источник |
|---|---|---|---|
| Allison | 29562546 | Gen6 C71M | [OEM](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf) |
| Allison | 29562547 | Gen6 C72M | [OEM](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf) |
| Allison | 29562548 | Gen6 C73M | [OEM](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf) |
| Allison | 29556882 | Gen5 A61 | [OEM](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf) |
| Allison | 29556883 | Gen5 A62 | [OEM](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf) |
| Allison | 29556884 | Gen5 A63 | [OEM](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf) |
| Allison | 29558100 | Gen5 A6C | [OEM](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf) |
| Allison | 29551869 | Gen4 A59 | [OEM](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf) |
| ZF | 6070023002 | TraXon 12TX | [SECONDARY](https://www.hnjingfu.com/chassis-parts/zf/ZF-Parts/2508.html) |
| ZF | 0501337233 | TraXon 12TX | [SECONDARY](https://www.hnjingfu.com/chassis-parts/zf/ZF-Parts/2508.html) |
| ZF | 0501331678 | TraXon 12TX | [SECONDARY](https://www.hnjingfu.com/chassis-parts/zf/ZF-Parts/2508.html) |
| ZF / WABCO | 6009074027 | AS Tronic | [SECONDARY](https://ecurepair.pt/caixa-velocidades/149-mdulo-caixa-de-velocidades-iveco-wabco-zf-as-tronic.html) |

## Eaton
8 ручных комбинаций FC/FMI по ServiceRanger, разделы TRTS0980 и TRTS0940. FC не равен SPN; в этом этапе не добавлялись автоматические преобразования.
- EATON_FULLER_ADVANTAGE / FC 11 FMI 12: Самопроверка выявила внутренний сбой TECU. [источник](https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080FC11)
- EATON_FULLER_ADVANTAGE / FC 12 FMI 13: Контроллер не определил корректную конфигурацию КПП. [источник](https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080FC12)
- EATON_ULTRASHIFT_PLUS / FC 63 FMI 1: Переключение не завершилось; ток двигателя выбора передачи ниже ожидаемого. [источник](https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC63)
- EATON_ULTRASHIFT_PLUS / FC 63 FMI 5: Переключение не завершилось; низкий ток и обнаружен обрыв либо замыкание на массу. [источник](https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC63)
- EATON_ULTRASHIFT_PLUS / FC 63 FMI 6: Обнаружено замыкание цепи двигателя переключения на питание. [источник](https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC63)
- EATON_ULTRASHIFT_PLUS / FC 63 FMI 12: Переключение не завершилось; выявлены колебания напряжения питания TECU. [источник](https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC63)
- EATON_ULTRASHIFT_PLUS / FC 99 FMI 12: Фактическое положение пальца переключения не соответствует заданному. [источник](https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC99)
- EATON_ULTRASHIFT_PLUS / FC 99 FMI 14: Запрошенная передача не соответствует текущему положению механизма. [источник](https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC99)

## FAST
[Описание AMT](https://fast-gear.com/integrated-amt/) подтверждает использование TCU, но не номера контроллеров и не диагностический протокол. Номера селекторов Kongsberg не заносятся как TCU. Нужна маркировка конкретной коробки и блока.

## Ограничения
Gen5 и Gen6 Allison несовместимы. Бюллетень отдельно описывает аутентификацию для программирования и некоторых действий Gen6; не переносить это автоматически на чтение DTC и не обходить защиту. Новых команд к оборудованию нет; CI не подтверждён.
