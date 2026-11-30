# TrakSOS Mini — широкий поиск источников, 30.11.2026

Всего: 81 уникальных URL в 4 группах. Это первичный отбор по результатам поиска, а не утверждение о полном чтении всех руководств. Повторные языковые версии и явные зеркала исключены; разные редакции, отдельные артикулы и технические страницы сохранены. Категории: OEM — изготовитель/его сервис; STD — организация стандартизации (аннотация, не купленный полный стандарт); OSS — открытые проекты/документация (лицензия проверяется); TECH — профессиональный источник; LEAD — вторичный кандидат, требующий сверки. PDF перечислены как кандидаты, коды из них в этом этапе не переносились.

## Autocom и совместимость (11)

| Источник | Тип | Применение / ограничение |
|---|---|---|
| [Autocom: TRUCKS](https://autocom.se/en/trucks-software) | OEM | Возможности фирменного ПО, не API |
| [Autocom: hardware](https://autocom.se/en/manual/hardware) | OEM | Семейства VCI, не переносить ICON на CDP+ |
| [Autocom: software manual](https://autocom.se/en/manual/software) | OEM | Работа с VCI и Bluetooth |
| [Autocom: support](https://autocom.se/en/technical-support) | OEM | Поддержка SPP, вопросы производителю |
| [Autocom: лицензирование](https://autocom.se/en/vehicle-diagnostic-license) | OEM | Условия доступа, не право на копирование базы |
| [Autocom 2026.05](https://autocom.se/en/article/release-2026-05-highlights) | OEM | Изменения покрытия |
| [Autocom 2025.10](https://autocom.se/en/article/release-2025-10-highlights) | OEM | Исторические изменения покрытия |
| [smooker/obd](https://github.com/smooker/obd) | OSS | GPL-3.0; сторонние наблюдения CDP+, USB, легковой образец; не копировать код без проверки лицензии |
| [smooker/obd HOWTO](https://github.com/smooker/obd/blob/main/HOWTO.md) | OSS | Формат захвата, границы исследования; нет подтверждения грузового Bluetooth |
| [DS150E documentation repository](https://github.com/delphi-ds150e/delphi-ds150e-diagnostic-software) | LEAD | Сторонние материалы, авторство и реализацию проверять |
| [automotive-protocol-re](https://github.com/Ydjin1984/automotive-protocol-re) | LEAD | Сторонние инструменты захвата; не доказательство CDP+ |

## Протоколы и захват (24)

| Источник | Тип | Применение / ограничение |
|---|---|---|
| [ISO 11992-4:2023](https://www.iso.org/standard/79622.html) | STD | Диагностика тягач–прицеп, аннотация стандарта |
| [ISO 11992-4:2014](https://www.iso.org/standard/55043.html) | STD | Историческая редакция |
| [ISO 7638-1:2018](https://www.iso.org/standard/70639.html) | STD | 24-вольтовый разъём |
| [ISO 14229-1:2026](https://www.iso.org/standard/87962.html) | STD | UDS, новая редакция; не смешивать с прежними |
| [SAE J1939-73:2026](https://saemobilus.sae.org/standards/j1939-73_202609-application-layer-diagnostics) | STD | Диагностический уровень, редакция 2026 |
| [SAE J1939/73:2024](https://saemobilus.sae.org/standards/j193973_202412-application-layer-diagnostics) | STD | Предыдущая редакция |
| [SAE J1939/73:2020](https://saemobilus.sae.org/standards/j193973_202006-application-layer-diagnostics) | STD | Историческая редакция |
| [SAE J1587](https://saemobilus.sae.org/standards/j1587_201301-electronic-data-interchange-microcomputer-systems-heavy-duty-vehicle-applications) | STD | Старые грузовики |
| [SAE data link overview](https://saemobilus.sae.org/papers/data-link-overview-heavy-duty-vehicle-applications-902215) | STD | История J1708/J1587/J1939 |
| [Linux ISO-TP](https://docs.kernel.org/networking/iso15765-2.html) | OSS | Адресация, FF/CF/FC, CAN FD |
| [Linux J1939](https://www.kernel.org/doc/html/latest/networking/j1939.html?highlight=socketcan) | OSS | Транспортные сеансы, адресация |
| [python-can-isotp docs](https://can-isotp.readthedocs.io/en/latest/) | OSS | Независимые тестовые векторы и адресация |
| [python-can-isotp repository](https://github.com/pylessard/python-can-isotp) | OSS | MIT, сверка лицензии перед заимствованием |
| [udsoncan connections](https://udsoncan.readthedocs.io/en/latest/udsoncan/connection.html) | OSS | Разделение транспорта и UDS |
| [pretty_j1587](https://github.com/ainfosec/pretty_j1587) | OSS | Сверка разборщика J1587; проверить лицензию |
| [Open-SAE-J1939 DM1](https://github.com/DanielMartensson/Open-SAE-J1939/blob/main/Src/SAE_J1939/SAE_J1939-73_Diagnostics_Layer/DM1.c) | OSS | Сверка структуры DM1 |
| [MicroControl J1939 diagnostics](https://microcontrol-germany.github.io/j1939-stack/j1939__diag_8h.html) | TECH | Список PGN; не разрешение на очистку |
| [Topcon DM1/DM2](https://opus-update.topcon.com/projektor/2022/online_manual/dm1_dm2.html) | OEM | Сопоставление SPN/FMI с источником |
| [CSS J1939-73 DBC](https://www.csselectronics.com/products/j1939-73-dbc-file-diagnostic-messages) | TECH | Коммерческий набор, лицензия отдельно |
| [Xirgo parameter 194](https://xirgo.gitlab.io/telematics/reanimate/antora/XT3400/LB1/reAnimate/Parameters/Parameter_194_DTC2_Vehicle_Bus_Diagnostic_Trouble_Codes.html) | OEM | Формат отчёта устройства; не прямой стандарт J1587 |
| [Android BluetoothDevice](https://developer.android.com/reference/android/bluetooth/BluetoothDevice) | OEM | RFCOMM, разрешения |
| [Android BluetoothSocket](https://developer.android.com/reference/android/bluetooth/BluetoothSocket?authuser=485) | OEM | Сокет, чтение и закрытие |
| [Android Bluetooth debug](https://source.android.com/docs/core/connect/bluetooth/verifying_debugging) | OEM | HCI snoop; учитывать конфиденциальность |
| [Wireshark USB capture](https://wiki.wireshark.org/CaptureSetup/USB/) | OSS | Пассивный захват USB |

## Прицепы — WABCO, Knorr, Haldex (24)

| Источник | Тип | Применение / ограничение |
|---|---|---|
| [ZF TEBS E 2025](https://www.wabco-customercentre.com/catalog/docs/8150100933.pdf) | OEM | Кандидат системного руководства, редакция 2025 |
| [WABCO TEBS E older](https://www.wabco-customercentre.com/catalog/docs/8150100823.pdf) | OEM | Историческое системное описание |
| [WABCO system overview](https://www.wabco-customercentre.com/catalog/docs/8150201433.pdf) | OEM | Разъёмы и поколения, требуется постраничная проверка |
| [WABCO 4801020620](https://www.wabco-customercentre.com/catalog/en_US/4801020620) | OEM | Артикул модулятора |
| [WABCO 4801020320](https://www.wabco-customercentre.com/catalog/en_GB/4801020320) | OEM | Другой артикул модулятора |
| [WABCO 4801020660](https://www.wabco-customercentre.com/catalog/en_US/4801020660) | OEM | Другой артикул модулятора |
| [WABCO 4801020840](https://www.wabco-customercentre.com/catalog/en_US/4801020840) | OEM | Мультивольтажная версия |
| [WABCO 4801020610](https://www.wabco-customercentre.com/catalog/en/4801020610) | OEM | Различение ревизий |
| [WABCO 4801020300](https://www.wabco-customercentre.com/catalog/en_US/4801020300) | OEM | Различение ревизий |
| [Knorr Diagnostics](https://truckservices.knorr-bremse.com/en/de/services/diagnostics/) | OEM | Новый продукт заменяет NEO и ECUtalk, подписка |
| [Knorr iTEBS X](https://truck.knorr-bremse.com/en/us/products/brake-control/electronic-braking-control/) | OEM | Семейство систем, не набор команд |
| [Knorr ECUtalk product data](https://8afjlxvy4piyx8zzzs6kqim.blob.core.windows.net/documents/EdJARuqtI0EBhB_Y136135-002-EN_WEB.pdf) | TECH | Кандидат фирменного листа, проверить издателя |
| [Knorr TEBS G2 diagrams](https://n0c357rmy1njbuit2friqwu.blob.core.windows.net/documents/LZKAL52dI0EBhB_Y213753-002-EN-WEB2.pdf) | TECH | Кандидат схем конкретных комплектаций |
| [Knorr ECUtalk user guide](https://manualzz.com/doc/27294980/knorr-bremse-tebs-ecutalk-trailer-electronics-user%E2%80%99s-guide) | LEAD | Копия руководства, проверить редакцию |
| [Haldex diagnostic tools](https://www.haldex.com/en/europe/trailer-application-guide/ebs/diagnostic/diag-tools/) | OEM | Проверено полное описание: EB+ ISO 7638 с 05.2005/B337; DIAG и H-CAN отдельно |
| [Haldex EB+ Gen3 guide](https://www.haldex.com/globalassets/europe/tag/eb/eb-files/006300018_en.pdf) | OEM | Кандидат таблиц DTC, постраничная сверка |
| [Haldex Info Centre](https://www.haldex.com/en/europe/trailer-application-guide/ebs/Features/info-centre/) | OEM | Поколения, версии ПО и индикация |
| [Haldex application guide](https://www.haldex.com/en/europe/trailer-application-guide/) | OEM | Общий каталог семейств |
| [Haldex EB+ Gen1](https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/) | OEM | Артикулы старых блоков |
| [Haldex EB+ cables](https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen3/cables/) | OEM | Жгуты Gen1/2/3 |
| [Haldex U-ABS retrofit](https://www.haldex.com/en/europe/trailer-application-guide/abs/u-abs/retrofit-guide/) | OEM | MGX / MODAL / MODULAR |
| [Haldex ABS 4.0 approvals](https://www.haldex.com/en/europe/trailer-application-guide/abs/abs-4.0/type-approvals/) | OEM | Типы и поколения |
| [Jaltest trailer coverage](https://www.jaltest.com/en/coverage/2/12/123/remorque/trailer/trailer/) | TECH | Чужое покрытие, только очередь исследований |
| [Eclipse trailer coverage](https://www.eclipse-tech.co.uk/jaltest-cv-coverage/trailer/) | LEAD | Старые ABS и современные EBS; не наше покрытие |

## VIE/ТСР, SORL и грузовики (22)

| Источник | Тип | Применение / ограничение |
|---|---|---|
| [VIE manufacturer](https://en.vie.com.cn/news_detail/31.html) | OEM | Подтверждение существования ABS/EBS/ESC, не протокол |
| [ТСР техническая литература](https://vbsauto.ru/literatura/) | OEM | Руководство VIE TEBS Diagnostic Tool |
| [ТСР/VIE DTC V1.01](https://694026.selcdn.ru/aspmaster1/system/attachment/attachment/1463/TEBS-________-_____-______________-V1.01-RUS.pdf) | TECH | Приоритетная таблица; сверить издателя/версию и страницы |
| [ТСР обучение](https://vbsauto.ru/technical-training/) | OEM | Контакт технической поддержки |
| [VIE интерфейс](https://trucktest.ru/TPACTECT_CAN.htm) | LEAD | Стороннее описание SUBSYSTEM и номеров WA; не подтверждение распиновки |
| [SORL manuals](https://sorl.ru/manuals) | OEM | Индекс руководств ABS, диагностика |
| [SORL диагностическое руководство](https://sorl.ru/manuals/rukovodstvo-dlya-diagnosticheskogo-oborudovaniya-sorl.pdf) | OEM | Приоритетная таблица ABS прицепа |
| [SORL оборудование](https://sorl.ru/categories/diagnosticheskoe-oborudovanie) | OEM | Артикулы устройств/кабелей |
| [SORL training](https://sorl.ru/news/tehnicheskiy-seminar-abs-ebs--ecas-sorl-tyagacha-i-avtobusa-3-6-march) | OEM | Путь к технической поддержке |
| [Scania RMI](https://www.scania.com/group/en/home/products-and-services/services/rmi.html) | OEM | Доступ к заводской информации |
| [Scania portal](https://www.scania.com/group/en/home/products-and-services/services/rmi/scania-rmi-portal.html) | OEM | SWS / SDP3 |
| [MAN workshop](https://www.man.eu/global/en/services-accessories/workshop-services/workshop-information/workshop-portal.html) | OEM | RMI |
| [MAN service portal](https://public.man.eu/portal/asp/en) | OEM | Схемы и бюллетени, регистрация |
| [KIRCHHOFF RMI index](https://www.kirchhoff-ecotec.de/en/rmi/) | TECH | Volvo, Renault, DAF, Iveco, Mercedes, Isuzu, Ford и другие |
| [Weichai Vietnam](https://weichai.com.vn/en/maintenance-support) | OEM | Руководства грузовых двигателей, кандидат на получение DTC |
| [Weichai WP12 Euro V manual](https://quanmach.com/wp-content/uploads/2017/12/tai-lieu-dong-co-weichai-WP12-E50-1.pdf) | LEAD | Копия руководства, проверка страниц и ревизии |
| [Weichai WP13 E50](https://beiben.cl/repuestos_servicio_tecnico/REPUESTOS_MOTOR_CHASIS_Y_EJES/CATALOGOS_MOTORES/WP13/WP13E50%20%20motor.pdf) | LEAD | Копия материала OBD, сверить точную модификацию |
| [Sinotruk MC11/13 codes](https://www.cphtc.com/en/sys-nd/1800.html) | LEAD | Сервисный ресурс, не заводская таблица |
| [SITRAK ChinaDiag](https://chinadiag.com/en/sitrak.html) | LEAD | Вторичные коды, не импортировать без OEM |
| [FAW ChinaDiag](https://chinadiag.com/en/faw.html) | LEAD | Вторичные коды, не импортировать без OEM |
| [Shacman ChinaDiag](https://chinadiag.com/shacman.html) | LEAD | Вторичные коды, не импортировать без OEM |
| [Cummins QuickServe](https://quickserve.cummins.com/info/qsol/faqs/contact_us.html) | OEM | Получение информации по двигателю |

## Выводы после открытия ключевых страниц

- Autocom CDP+ исследован сторонним проектом smooker/obd на USB с легковым образцом. Проект не предоставляет готового проверенного драйвера Autocom для грузовиков и прицепов; нельзя переносить его результаты на Bluetooth или другие ревизии. GPL-3.0: не включать чужой код без анализа лицензии.
- Haldex прямо указывает ISO 7638 CAN для EB+ с 05.2005, начиная с ПО B337. Старые системы требуют отдельной проверки через DIAG; это условие фирменной системы, не разрешение на активное подключение. Для EB+ 4.0 отдельно указан H-CAN.
- Knorr-Bremse сообщает о переходе от NEO/ECUtalk к подписному продукту Knorr-Bremse Diagnostics вместе с Cojali. Наличие коммерческой диагностики не означает наличия публичных команд VCI.
- VIE/ТСР: есть русскоязычный кандидат DTC V1.01, литература и отдельный интерфейс; сверить версию модулятора и право на включение данных.
- SORL: индекс руководств и специальное оборудование. Не переносить коды WABCO на SORL.
- Tepsee: в этой выборке не установлены точный производитель и модель. Не считать синонимом VIE/ТСР, не подбирать кабель или протокол по созвучию. Нужен шильдик.
- Китайские двигатели: Weichai WP12/WP13 и Sinotruk MC11/13 — приоритетные кандидаты для следующего извлечения кодов; вторичные сайты не являются подтверждёнными таблицами.

## Очередь следующего этапа

1. Сверить страницы DTC VIE/ТСР, SORL, Haldex с версиями и источником; не копировать целые таблицы без разрешения.
2. Получить изолированный USB/SPP trace конкретного VCI, включая cold boot, модель и прошивку без идентификаторов пользователя. Сопоставлять только наблюдавшиеся метаданные.
3. Подготовить офлайн сопоставление UDS request/response, FC и идентификатора ЭБУ; затем отдельные стендовые допуски.
4. Получить точный номер конвертера ISO 11992 и схемы каждого проверяемого кабеля. Активный обмен выключен до проверки.
