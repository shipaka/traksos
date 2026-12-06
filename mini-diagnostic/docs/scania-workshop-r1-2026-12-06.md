# Scania R1 — 2026-12-06

- 38 curated model labels added, not 38 verified ECU configurations; 19 scoped component references.
- 146 existing EMS-S6 keys preserved; editorial diagnostic guidance added to 102; 14 separate COO keys for four part numbers.
- Android workshop navigation: 124 is a documented S6 HPI candidate only. R/P420 HPI/PDE names do not prove S6 revision. New R/L Euro 6 2024+ references not linked to old codes. COO is separately selectable by ECU identity, not assumed by model.
- TechBase candidate JSON mirrors 160 rows; import approval and actual server deployment remain separate.
- Sources: https://www.jaltest.com/en/coverage/1/6/CAMION/scania/ ; https://www.truckfixdiagn.com/scania/scania-ems-s6/ ; https://td-truck.ru/coo-kody-neispravnostey-koordinatora-scania/ ; https://www.scania.com/group/en/home/about-scania/heritage.html .
- No fabricated voltages, resistance limits, pin numbers, wiring colors, or automatic ECU addresses. Exact VIN/ECU manuals required. Diagnostics do not prove roadworthiness. No live connection or calibration added.
- Remaining: full legacy 3/4-series and T-series ECU mapping; modern EMS/COO/EBS/GMS/TMS/APS/ELC/EEC/ICL fault dictionaries; VIN-specific electrical drawings, test conditions, thresholds, and professional repair cards; CI and field checks.

## R2 — scope correction and generation coverage

- 88 additional Euro 6 / Euro 3–5 generation-specific selection labels (source: https://www.jaltest.com/en/coverage/1/6/CAMION/scania/). These are catalog labels, not verified compatibility or production dates.
- 13 additional component references: 124 ABS/EBS, ELC, COO; R420 COO and BWS. Sources: https://www.jaltest.com/en/coverage/29464/1/6/89/truck/scania/124/ and https://www.jaltest.com/en/coverage/1/6/485/truck/scania/r-420/ .
- 25 new COO codes (39 total), 185 mirrored server candidates total. Includes pedal channels, network segmentation, pressure sensors, starting signal timing, splitter valves and trailer ABS. Source: https://td-truck.ru/coo-kody-neispravnostey-koordinatora-scania/ . The 5 minute condition is fault registration, not a recommended starter test. No brake road tests recommended.
- Supersedes R1 model link: S6 HPI listing is not evidence that the S6 secondary code table for PDE/industrial variants applies to 124. Removed model-specific EMS-S6 link in Android and TechBase. Table remains manually selectable only. Further distinction requires exact ECU and OEM manual.
- Regression tests updated; final CI not verified. Server candidate import and full professional repair-card integration not completed.
