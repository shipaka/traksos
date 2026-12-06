# Engine DTC research — service bulletin conditions and KAMAZ dashboard

This is research staging, not runtime or an approved repair procedure. No live ECU access or automatic clearing, programming, forced regeneration. The earlier #574 CI was running; separate branch preserves that exact head and the signed APK candidate.

## Detroit: 7 scoped DTC references
Source D1: Detroit 16 TS-11, 12 May 2016, page 1, https://static.nhtsa.gov/odi/tsbs/2016/MC-10130378-9999.pdf
Source D2: Detroit 23TS-05Rev, August 2023, page 1, https://static.nhtsa.gov/odi/tsbs/2023/MC-10241588-0001.pdf
Both page images checked. Historical bulletins; seek current revision before repair.

| SPN/FMI | Component / failure (RU) | Scope |
|---|---|---|
| 521018/0 | Недостоверность группы датчиков №1 | D1 GHG17 DD |
| 110/9 | Нет ожидаемого CAN-сигнала температуры ОЖ | D1 GHG17 DD |
| 1637/2 | Недостоверный сигнал температуры ОЖ на выходе | D1 GHG17 DD |
| 110/0 | Высокая температура ОЖ | D1 GHG17 DD |
| 3563/16 | Повышенное расхождение атмосферного и впускного давления | D1 GHG17 DD |
| 2659/0 | Избыточный поток EGR относительно цели | D2 DD16/GATS 2.0 |
| 3216/20 | Высокий показатель кислородного насоса датчика NOx | D2 DD16/GATS 2.0 |

D1: when faults occur just after startup with auxiliary heating, investigate temperature differences and applicability of MCM calibration bulletin; do not infer sensor failure solely from code. Rule matches only identified DD GHG17, not Mercedes/KAMAZ. D2: paired faults on MCM software 19.1.1.3 or 19.2.1.4 may reflect calibration. Historical bulletin describes 25% derate and inhibited DPF regeneration. Refer to authorized service and current OEM repair revision; do not implement reflash or clear in Mini. Do not prescribe replacement of sensors solely from these codes. This does not rule out actual faults.

## KAMAZ — 3 scoped DTC references and 5 displayed addresses
Source K1: https://uzst.ru/poleznaya-informaciya/rukovodstvo-po-ekspluatacii-avtomobilej-kamaz/vozmozhnye-neispravnosti-agregatov-i-sistem-avtomobilya-samopomoshh/indikaciya-i-ustranenie-neispravnostej
Source K2: https://uzst.ru/poleznaya-informaciya/rukovodstvo-po-ekspluatacii-avtomobilej-kamaz/vozmozhnye-neispravnosti-agregatov-i-sistem-avtomobilya-samopomoshh/procedura-chteniya-diagnosticheskih-kodov-neispravnostej
Body-builder reproduction of operating instructions; edition and precise vehicle applicability not established.

| SPN/FMI | Description RU | First safe check |
|---|---|---|
| 95/7 | Возможное ограничение подачи топлива через фильтры (двигатель КАМАЗ, K1) | Сверить применимость руководства, историю фильтров; не вскрывать рампу |
| 1761/18 | Низкий уровень AdBlue (Cummins, K1) | Сверить фактический уровень и сигнал |
| 1761/1 | Критически низкий уровень AdBlue (Cummins, K1) | Проверить уровень, если нормальный — диагностировать систему |

K2 describes dashboard display addresses: 0 engine, 11 ABS, 61 SCR, 30 electrical systems, 238 tachograph. These are decimal values for this documented dashboard, not universal mapping of J1939 source addresses or proof of a physical block. Capture address with SPN/FMI and dashboard source. A manually entered observation must be distinguished from actual ECU communication.

## Cummins 36 candidate rows
Adjacent JSON holds a scoped transcription of factual FC/SPN/FMI identifiers and independent short Russian labels. Manufacturer table 0057141 was available as parsed text only; screenshot failed. Document not proven applicable to truck models. Verify by ESN against current official manual: https://quickserve.cummins.com/info/index.html and https://quickserve.cummins.com/info/qsol/news/new_service_page.html. No sensor resistance or voltage asserted without exact pinout and procedure. No single global mapping from FC to SPN/FMI across all versions.

## Integration gates
Deduplicate against existing Mini and technical base by namespace, family, exact applicability, raw code and FMI. Do not count candidates as new unique runtime DTC. Preserve original sources and add version scope, verified revision, safe check, and explicit unknown fields. Bulletin matching: exact family, software, paired DTC and operating conditions; unknown conditions must yield candidate only. No replacement recommendation solely from code. Regression examples: DD16 pair with known listed software = show bulletin candidate; unknown software = request identification; DD15 = D2 not applicable; single code = not sufficient to assert paired failure; KAMAZ address 11 = dashboard label only, not verified ECU identity.

Total: 36 Cummins references + 7 Detroit + 3 KAMAZ/Cummins dashboard references = 46 candidates, 5 dashboard labels, 2 historical OEM bulletins. No hardware evidence or runtime integration. Full duplicate audit and exact model applicability still outstanding.
