# Годы и подключения CAN в Mini

Один профиль подключения объединяет соседние годы для конкретной модели, рынка, разъёма, протокола и скорости. Год, вариант контроллера и выбранная система остаются в журнале. Смена блока не переносит его адрес и команды. Пропущенные годы не заполняются.

## Северная Америка

Для VN, VHD и VAH с двигателем Volvo и прямым подключением к OBD13 используются две редакции раздела 3 Volvo Trucks North America. На контактах 3/11 в обеих редакциях J1939 250 кбит/с. Контакт 12 относится к J1708. Указанные годы ограничивают предложение внутри приложения. Важна дата производства.

- [VECU4, 2013–2020](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2023/maint-1567837-volvo-section-3-vecu4-updates.pdf#page=42)
- [VECU5, 2021–2024, см. также дату перехода на стр. 1](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/volvo-section3-vecu5-final.pdf#page=42)

Для VNL с двигателем Volvo, VECU5 и прямым подключением к OBD13 выделены модельные годы 2022–2024. [Руководство Volvo](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/volvo-section3-vecu5-final.pdf) упоминает VNL на стр. 34, указывает назначение контактов на стр. 42 и скорость на стр. 65. Нижняя граница взята из [указателя руководств по модельному году](https://www.volvotrucks.us/parts-and-services/services/body-builder-support/manuals/). Год перехода 2021 пропущен. Для VNL с Cummins, нового поколения VN(4), VNR и VNX этот вариант не предлагается. Совпадение источников не подтверждает физический ответ на запросы Mini.

## Справочные наблюдения

Таблица не даёт разрешения на передачу. Редакция схемы не задаёт модельный год. Карты телематики не доказывают диагностический протокол. Для открытых диапазонов предел выбора года в этой версии — 2026.

| Машина | Диапазон или документ | Точка | Контакты | кбит/с |
|---|---|---|---|---|
| [КАМАЗ 5490 NEO дизель](https://sftp.fmsvega.com/CanDatabase/Trucks/KAMAZ/KAMAZ_5490_NEO_%28Diesel%29_2020-/KAMAZ_5490_NEO_2020-_CAN-manual_v1.1.pdf) | 2020+ | Место не указано | — | 250 |
| [КАМАЗ 65111](https://sftp.fmsvega.com/CanDatabase/Trucks/KAMAZ/KAMAZ_6511_2007-/KAMAZ_6511_2007-_CAN-manual_v1.0.pdf) | 2007+ | OBD-II | 6/14 | 250 |
| [КАМАЗ 65115](https://sftp.fmsvega.com/CanDatabase/Trucks/KAMAZ/KAMAZ_65115_2007-/KAMAZ_65115_2007-_CAN-manual_v1.0.pdf) | 2007+ | За панелью приборов | — | 250 |
| [КАМАЗ Компас 5](https://sftp.fmsvega.com/CanDatabase/Trucks/KAMAZ/%D0%9A%D0%90%D0%9C%D0%90%D0%97_%D0%9A%D0%BE%D0%BC%D0%BF%D0%B0%D1%81_5/%D0%9A%D0%90%D0%9C%D0%90%D0%97_%D0%9A%D0%BE%D0%BC%D0%BF%D0%B0%D1%81_5_CAN-manual_v1.0.pdf) | — | OBD-II | 6/14 | 250 |
| [DAF CF / XF](https://www.dafbbi.com/-/media/files/bbi/euro-3-5/bodybuilder-guidelines/en/bbg200919en.pdf?hash=49B03A7881FFB04D173EAC9245D6B64B&rev=-1#page=341) | ред. 2009 | HD-OBD A100 | 6/14 | — |
| [FAW J7](https://sftp.fmsvega.com/CanDatabase/Trucks/FAW/FAW_J7_2023-/FAW_J7_2023-_CAN-manual_v1.2.pdf) | 2023+ | OBD-II | 3/11 и 6/14 | 250 и 500 либо 250 |
| [IVECO Daily](https://sftp.fmsvega.com/CanDatabase/Trucks/IVECO/IVECO_DAILY_2013%20-%202016/IVECO_DAILY_2013-2016_CAN-manual_v1.0.pdf) | 2013–2016 | OBD-II | 6/14 | 500 |
| [IVECO Daily](https://sftp.fmsvega.com/CanDatabase/Trucks/IVECO/IVECO_Dayli_2020-/Iveco_Dayli_2020-_CAN-manual_v1.0.pdf) | 2020+ | Приборная панель | — | 500 |
| [MAN TGX / TGS](https://pdfcoffee.com/man-truck-power-train-manager-ptm-trucknology-generation-tgs-tgx-t160-022012-2-pdf-free.html) | ред. 02.2012 | HD-OBD | 6/14 | — |
| [Mercedes-Benz Actros III](https://sftp.fmsvega.com/CanDatabase/Trucks/Mercedes/Mercedes_Actros_gen3_2011-2013/Mercedes_Actros_gen3_2011-2013_CAN-manual_v1.1.pdf) | 2011–2013 | За бардачком | — | 500 |
| [Mercedes-Benz Actros IV](https://sftp.fmsvega.com/CanDatabase/Trucks/Mercedes/Mercedes_Actros_gen4_2013-2019/Mercedes_Actros_gen4_2013-2019_CAN-manual_v1.0.pdf) | 2013–2019 | Жгут у предохранителей | — | 500 |
| [Mercedes-Benz Actros V](https://sftp.fmsvega.com/CanDatabase/Trucks/Mercedes/Mercedes_Actros_gen5_2019-/Mercedes_Actros_gen5_2019-_Can-manual_v1.1.pdf) | 2019+ | Панель со стороны пассажира | — | 500 |
| [Scania G440](https://sftp.fmsvega.com/CanDatabase/Trucks/Scania/Scania_G440_2017/Scania_440_2017_CAN-manual_v1.0.pdf) | 2017 | Место не указано | — | 500 |
| [Scania G500](https://sftp.fmsvega.com/CanDatabase/Trucks/Scania/Scania_G500_2020-/Scania_G500_CAN-manual_v1.0.pdf) | 2020+ | Место не указано | — | 500 |
| [SHACMAN X5000](https://szq.sxqc.com/upload/file/2025/04/16/710d49d443e1404bb6032241ad972096.pdf#page=151) | — | OBD | 6/14, 12/13, 3/11, 2/10, 1/9 | — |
| [SHACMAN X6000](https://shacmanafrica.co.za/wp-content/uploads/2025/02/1.X6000-Basic-Electrical-Harness-positions.pdf#page=5) | — | OBD | 6/14 | 500 |
| [SHACMAN X6000](https://shacmanafrica.co.za/wp-content/uploads/2025/02/1.X6000-Basic-Electrical-Harness-positions.pdf#page=5) | — | OBD | 3/11 | 500 |
| [SHACMAN X6000](https://shacmanafrica.co.za/wp-content/uploads/2025/02/1.X6000-Basic-Electrical-Harness-positions.pdf#page=5) | — | OBD | 2/10 | 250 |
| [SHACMAN X6000](https://shacmanafrica.co.za/wp-content/uploads/2025/02/1.X6000-Basic-Electrical-Harness-positions.pdf#page=5) | — | OBD | 1/9 | 1000 |
| [SITRAK C7H Nano+TFT](https://voyager-77.ru/wp-content/uploads/2024/01/Sitrak-C7H.-%D0%AD%D0%BB%D0%B5%D0%BA%D1%82%D1%80%D0%B8%D1%87%D0%B5%D1%81%D0%BA%D0%B0%D1%8F-%D1%81%D1%85%D0%B5%D0%BC%D0%B0-c-VCU.pdf#page=10) | ред. 01.2022 | XOBD | 6/14 и 11/12 | — |
| [Volvo FH](https://sftp.fmsvega.com/CanDatabase/Trucks/Volvo/Volvo_FH_2009-2013/Volvo_FH_2009-2013_CAN-manual_v1.0.pdf) | 2009–2013 | 4 контакта под предохранителями | — | 250 |
| [Volvo FH](https://sftp.fmsvega.com/CanDatabase/Trucks/Volvo/Volvo_FH_2019-/Volvo_FH_2019-_CAN-manual_v1.1.pdf) | 2019+ | 4 контакта под предохранителями | — | 250 и 500 |
| [Volvo FM](https://sftp.fmsvega.com/CanDatabase/Trucks/Volvo/Volvo_FM_2020-/Volvo_FM_2020-_Can_manual_v1.0.pdf) | 2020+ | Под блоком реле и предохранителей | — | 500 для CAN1 |
