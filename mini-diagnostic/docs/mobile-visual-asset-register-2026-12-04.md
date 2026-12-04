# Реестр недостающих визуальных материалов Mini Diagnostic — 04.12.2026

Источники: CoverageRoadmap.kt (38 карточек семейств прицепных ЭБУ), tools/prepare_debug_module_photos.py (25 сопоставленных источников внутренней отладочной сборки). Аудит исходников, не подтверждение содержимого опубликованного APK.

**Статусы:** SEARCH — точный источник отсутствует в подготовщике; DEBUG_ONLY — источник есть, но пригодность, успешная загрузка и права для распространения не подтверждены; ILLUSTRATION — нужен собственный визуальный материал. Все 38 семейств требуют проверки релизной фотографии. Не заменять соседним поколением, не выдавать иллюстрацию за фото.

## P1 — нет точного источника в подготовщике (13)
| ID | Производитель | Модель | Статус |
|---|---|---|---|
| zf-tebs-c | WABCO / ZF | TEBS C | SEARCH |
| zf-tcs-i | WABCO / ZF | TCS I | SEARCH |
| kb-a18 | Knorr-Bremse | A18 | SEARCH |
| kb-kb4ta-d | Knorr-Bremse | KB4-TA D | SEARCH |
| haldex-abs4 | Haldex | ABS 4.0 | SEARCH |
| haldex-mgx | Haldex | MGX | SEARCH |
| vie-tebs-subsystem | VIE / ТСР | TEBS without CAN 24 module | SEARCH |
| kormee-research | Ruili KORMEE | TEBS (exact ECU model pending) | SEARCH |
| sorl-research | SORL | Trailer TEBS (35682030050 — supplier catalog) | SEARCH |
| ekran-ebp | Экран (Беларусь) | АБС-П, ЭБП | SEARCH |
| ekran-ebpv | Экран (Беларусь) | ЭБП-В АДЮИ.453633.024 | SEARCH |
| bendix-adv-single | Bendix | TABS-6 Advanced Single-Channel | SEARCH |
| bendix-adv-mc2 | Bendix | TABS-6 Advanced MC Gen2 | SEARCH |

## P2 — источники для внутреннего debug (25)
| ID | Производитель | Модель | Статус |
|---|---|---|---|
| zf-tebs-d | WABCO / ZF | TEBS D | DEBUG_ONLY |
| zf-tebs-e | WABCO / ZF | TEBS E | DEBUG_ONLY |
| zf-iebs | WABCO / ZF | iEBS | DEBUG_ONLY |
| zf-vario-c | WABCO / ZF | Vario C | DEBUG_ONLY |
| zf-vcs | WABCO / ZF | VCS I | DEBUG_ONLY |
| zf-vcs-ii | WABCO / ZF | VCS II | DEBUG_ONLY |
| zf-tcs-ii | WABCO / ZF | TCS II | DEBUG_ONLY |
| kb-tebs4 | Knorr-Bremse | TEBS4 | DEBUG_ONLY |
| kb-g20 | Knorr-Bremse | TEBS G2.0 | DEBUG_ONLY |
| kb-g21 | Knorr-Bremse | TEBS G2.1 | DEBUG_ONLY |
| kb-g22 | Knorr-Bremse | TEBS G2.2 | DEBUG_ONLY |
| kb-itebs-x | Knorr-Bremse | iTEBS X | DEBUG_ONLY |
| kb-kb3ta | Knorr-Bremse | KB3-TA | DEBUG_ONLY |
| kb-kb4ta | Knorr-Bremse | KB4-TA | DEBUG_ONLY |
| haldex-eb1 | Haldex | EB+ Gen1 | DEBUG_ONLY |
| haldex-eb2 | Haldex | EB+ Gen2 | DEBUG_ONLY |
| haldex-eb3 | Haldex | EB+ Gen3 | DEBUG_ONLY |
| haldex-eb4 | Haldex | EB+ 4.0 | DEBUG_ONLY |
| haldex-uabs | Haldex | U-ABS | DEBUG_ONLY |
| haldex-modal | Haldex | MODAL | DEBUG_ONLY |
| haldex-modular | Haldex | MODULAR | DEBUG_ONLY |
| vie-tebs | VIE / ТСР | TEBS (CAN 24 variants) | DEBUG_ONLY |
| sorl-trailer-abs | SORL | Trailer ABS / TABS+RSS (tester 36302900020) | DEBUG_ONLY |
| bendix-tabs6 | Bendix | TABS-6 Standard/Premium | DEBUG_ONLY |
| haldex-plc | Haldex | PLC Select / PLC Plus | DEBUG_ONLY |

## Иллюстрации интерфейса
| ID | Экран | Необходимый материал | Статус |
|---|---|---|---|
| UI-01 | Активация / настройки / шапки | Векторный логотип TrakSOS без прямоугольного фона, сохранить утверждённый знак | ILLUSTRATION |
| UI-02 | Заставка | Портретная высокодетальная композиция без марки машины и дополнительных надписей; текущий кадр — временный | ILLUSTRATION |
| UI-03 | Главная | Высокодетальный широкий кадр тягач + полуприцеп в согласованном стиле | ILLUSTRATION |
| UI-04 | Выбор техники | Два раздельных изображения тягача и полуприцепа, единый ракурс, без фона | ILLUSTRATION |
| UI-05 | Подключение | Autocom/Delphi CDP+ — проверенный внешний вид конкретной версии; собственный TrakSOS Mini — фото после утверждения корпуса | ILLUSTRATION |
| UI-06 | Справка прицепов | Передняя ISO 7638, боковой диагностический порт, разъём конкретного модуля; точная модель и проверенный источник | ILLUSTRATION |
| UI-07 | Справка тягачей | Диагностический разъём по конкретной марке и модели, проверенный источник | ILLUSTRATION |
| UI-08 | Ошибки и рекомендации | Фотографии датчиков ABS, модуляторов, разъёмов, пневматических узлов и других деталей по точным артикулам | ILLUSTRATION |
| UI-09 | Поиск ЭБУ тягачей | Поартикульный реестр фотографий двигателя, КПП, EBS, SCR/DPF, ECAS, приборки, кузовных блоков и ретардера; отдельная инвентаризация всех артикулов | ILLUSTRATION |

## Условия приёмки
- Для фото: точный ID/артикул, поколение и вариант, URL источника, право распространения, оригинальный размер, фактическое разрешение и SHA256 файла, статус визуальной сверки и проверки APK.
- Приоритет: читаемый шильдик и форма разъёма; желательно оригинал от 1200 px по длинной стороне, без искусственного увеличения. Малые оригиналы маркировать и искать замену.
- Для иллюстраций: единый стиль, графит/оранжевый, прозрачный фон где нужен, достаточное исходное разрешение; схемы соединений только по проверенной документации.
- Основные технические плитки теперь используют текстовые обозначения (ABS/EBS, ECU, ECAS, DTC, DATA) с русским названием. Это навигационные категории, не идентификация ЭБУ. Альтернатива: фото + текст, либо только текст в компактном списке. Не возвращать неясные самодельные пиктограммы.
- Отдельно проверять release и debug: права на внутреннюю демонстрацию не равны правам публикации.


## Утверждённый стиль плиток
Реалистичные компоненты на всю плитку; без подмены соседним узлом. Поштучные задания по 22 категориям, включая функции диагностики: [mobile-realistic-tile-artwork-2026-12-04.md](mobile-realistic-tile-artwork-2026-12-04.md). Существующий полуприцеп используется как категорийная иллюстрация; остальная 21 категория требует материалов. Ранее перечисленные 38 семейств ЭБУ остаются отдельной очередью поиска.

## Поартикульный реестр UI-08 / UI-09
[mobile-part-photo-register-2026-12-04.tsv](mobile-part-photo-register-2026-12-04.tsv): 174 точных записей каталога (94 грузовых, 80 прицепных), включая все четыре расширения MiniPartCatalog. Каждая строка имеет производителя, семейство, исходный артикул, тип узла, источник каталожного номера и статус поиска фотографии. Каталожная ссылка не означает найденное фото или разрешение на распространение. Все позиции SEARCH_EXACT_PHOTO: в поартикульном UI нет подтверждённых фото; debug фото семейства не заменяет точный артикул. Не использовать похожий блок или менять ведущие нули.

Ревизия UI-03: найден существующий композиционный ориентир `web/public/traksos-service-scenes-desktop-hq.webp` (третья сцена); не отдельный мастер, к выпуску не принят. В реестр категорий добавлен REFERENCES — самостоятельное изображение справочников.
