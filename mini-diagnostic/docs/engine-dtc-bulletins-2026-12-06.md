# Engine DTC research — service bulletin conditions and KAMAZ dashboard

This is research staging, not runtime or an approved repair procedure. No live ECU access or automatic clearing, programming, forced regeneration. The earlier #574 CI was running; separate branch preserves that exact head and the signed APK candidate.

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
Deduplicate against existing Mini and technical base by namespace, family, exact applicability, raw code and FMI. Do not count candidates as new unique runtime DTC. Preserve original sources and add version scope, verified revision, safe check, and explicit unknown fields. Regression example: KAMAZ address 11 = dashboard label only, not verified ECU identity.

Total: 36 Cummins references + 3 KAMAZ/Cummins dashboard references = 39 candidates, 5 dashboard labels. No hardware evidence or runtime integration. Full duplicate audit and exact model applicability still outstanding.
