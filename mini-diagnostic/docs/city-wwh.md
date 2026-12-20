# Городские грузовики и WWH-OBD · 20.12.2026

## Что проверить в Mini

В импорте записей грузовика выберите «Полный ответ UDS». Синтетический пример
`59 42 33 FF E0 04 80 12 34 56 01` содержит одну запись DTC 123456,
серьёзность 80, статус 01. Это ответ для офлайн-проверки. Для записи ISO-TP
нужны фактические идентификаторы ответов из журнала. Тест WwhTruckReportTest
проверяет также потерю последнего кадра.

Поддержан только готовый ответ 59 42 с форматами 02 и 04. Группа, маски,
серьёзность, статус и трёхбайтный код показаны в HEX. Формат нужно сохранять
при сопоставлении с документацией ЭБУ. Пустой список относится к фильтру
конкретного ответа. При неизвестном формате, повторе DTC или неполной записи
проверяйте исходный HEX. Никакого автоподбора профиля, контактов или передачи.
[Сверка структуры ответа](https://udsoncan.readthedocs.io/en/latest/_modules/udsoncan/services/ReadDTCInformation.html)
и [Правила ООН №49, приложение 9B](https://unece.org/fileadmin/DAM/trans/main/wp29/wp29regs/R049r5am2e.pdf).

## Каталог выбора

Индексы региональных версий сохранены как в источниках. Они не определяют рынок конкретного VIN.

| Марка и источник | Дополнения |
| --- | --- |
| [IVECO AU](https://www.iveco.com/brisbane/-/media/IVECOdotcom/Australia/PressReleases/PDF/2026/New-IVECO-Daily-arrives-with-enhanced-safety-revised-interior-and-more.pdf) | Daily 42S, 50C, 70C |
| [Hyundai](https://trucknbus.hyundai.com/global/products/truck/mighty) | Mighty EX5, EX6 |
| [Isuzu UK](https://isuzutruck.co.uk/specification-sheets/) | N35.120, N55.150N, N75.150, N75.175, N75.190 |
| [Hino AU](https://www.hino.com.au/300/specifications/) | 300 с индексами 616, 716, 816, 916 |
| [FUSO](https://www.fuso-trucks.com/product/canter/8-55-tonnes/) | Canter 3S13, 3S15, 3C13, 3C15 |
| [HOWO](https://www.cnhtc.com.cn/sinotruk_en/ppycp/ppcp/qkxl/index.html) | Hanjiang, Tongshuai |
| [SITRAK](https://www.cnhtc.com.cn/eportal/ui?pageId=779e3996ce024bb8a40399ba3e98dad9) | серия G |

Поиск «Синотрак» показывает Sinotruk, HOWO и SITRAK. Существующие ключи
истории и выбор конкретных марок сохраняются.

## Диагностика современных машин

[Autocom TRUCKS](https://autocom.se/en/trucks-software) разделяет сканирование систем,
идентификацию и EOBD. [Выпуск 2026.09](https://autocom.se/en/article/release-202609-highlights)
перечисляет отдельные функции по моделям. Это не таблица совместимости Mini.
[ICON](https://autocom.se/en/docs/hardware/icon) имеет CAN FD и DoIP.
Для конкретного CDP+ нужно отдельно сверить аппаратную версию, прошивку и кабель.

В Mini CdpJ1939Route содержит три пары контактов и две скорости для каждой.
Это кандидаты из анализа прошивки. Разъём и год не дают основания для перебора.
J1939 DM1/DM2, UDS и WWH-OBD различаются. Для каждой комплектации фиксировать
источник схемы, канал, адрес ответившего ЭБУ, его идентификатор, протокол,
положительный ответ или отказ. Разделять отсутствие связи Bluetooth, отказ
инициализации адаптера, молчание ЭБУ, отрицательный ответ и пустой список.

[Scania](https://publish-prod.bbp.aem-cloud.scania.com/trucks/en/tools-and-services/electric-configuration.html)
для защищённой электросистемы 7 (9742B) указывает SWS с VCI4.
NTG, Euro 6 и версия электросистемы — разные характеристики. Для SITRAK,
HOWO и городских серий выше источники подтверждают наименования.
Применимость конкретного запроса проверяется отдельно для каждого ЭБУ.

### Daily по поколениям

Дополнительно к 21 позиции выбора добавлены четыре периода Daily и 32 связи с системами.
Пограничные годы перекрываются. Сверяйте установленный блок и комплектацию.

| Покрытие Jaltest | Двигатель | Подвеска в каталоге |
| --- | --- | --- |
| [2016–2019](https://www.jaltest.com/en/coverage/4/29/7385/lcv/iveco-diagnostics/daily/) | EDC 17 + SCR | ECAS 4x2 S2000 |
| [2019–2021](https://www.jaltest.com/en/coverage/4/29/12875/lcv/iveco-diagnostics/daily/) | EDC 17 | ASM Wabco (K-line) |
| [2021–2024](https://www.jaltest.com/en/coverage/4/29/16714/lcv/iveco-diagnostics/daily/) | EDC MD1 | ASM Wabco (K-line), ASM AMK AirPro, CDC |
| [2024+](https://www.jaltest.com/en/coverage/4/29/21330/lcv/iveco-diagnostics/daily/) | EDC MD1 | ASM AMK AirPro, CDC |

Указание K-line относится только к названной системе. Контакты и разрешение
на подключение из этой записи не выводятся. Общее имя Daily и грузовой индекс
50C не определяют поколение. eDaily остаётся отдельной позицией.
