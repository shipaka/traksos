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

## R3 — EBS 2.x / APS / EEC3

- 111 added DTC candidates: 72 EBS 2.0–2.2 lamp keys, 25 APS keys for six part numbers, 14 EEC3 keys for six part numbers. 296 cumulative Android/TechBase candidates; 150 new vs pre-R1. Exact Android-to-JSON comparison verified for R3, all JSON candidate keys unique.
- EBS source: https://autogeriko.com/page-532.html . Scania 124 shows the manual as a candidate because the catalog lists EBS 2.x; not a verified installation or live route. No modern R model link. Exclude 2/1 (end marker), preserve slash format; wheel-position inconsistencies in source marked instead of guessed. Includes D39 supply, T46 signal/supply, passive wheel sensor resistance, pad sensor supply and pressure imbalance conditions. Confirm exact schematic before measuring.
- APS source: https://td-truck.ru/aps-kody-neispravnostey-sistemy-snabzheniya-vozduhom-scania/ . Voltage and pressure values are code registration/deactivation thresholds, not service targets. No pressure adjustment or unsafe road tests.
- EEC3 source: https://td-truck.ru/eec-kody-neispravnostey-sistemy-kontrolya-za-vrednymi-vybrosami-scania/ . Omitted ambiguous upstream sensor codes 1077–1080. Exact ECU identity required for SCR checks.
- Workshop system tags and export formats updated. Regression tests added. Production import, professional tier presentation, full OEM wiring, and CI still unverified.

## R4 — Opticruise / retarder / GMS

- 106 additional scoped DTC candidates: SCANIA_OPTICRUISE_1995 64, SCANIA_RET_4_BLINK 17, SCANIA_GMS_1548413 9, SCANIA_RET_1548413 10, SCANIA_GMS_ALLISON_REF 6. Total 402 server candidates. Old E0xx, lamp RET, digital RET/GMS and Allison-specific GMS separated.
- Scania 05:05-02 (1995), pp. 21–52, HTML copy: https://manualmachine.com/scania/opticruise/16368456-troubleshooting/. Only that E5 scheme; identifiers and pins verified against visible text, not live vehicle. No modern Opticruise automatic applicability.
- Hydraulic retarder 4 series: https://autogeriko.com/retarder.html. Model-level candidate only, verify configuration. Numeric DTC thresholds distinguished from operating targets. Digital GMS and RET: https://td-truck.ru/gms-kody-neispravnostey-sistemy-upravleniya-korobkoy-peredach-i-zamedlitelem-scania/. Four part numbers per table, Allison kept separate. No inferred pinouts, no road testing, no ECU programming.
- Regression assertions, workshop tags, export and TechBase catalog updated. CI and production import still pending.

## R5 — EMS fuel / SMS height / ICL

- 63 additional scoped DTC candidates: SCANIA_EMS_RAIL_REF 9, SCANIA_EMS_SUPPLY_REF 5, SCANIA_EMS_2098_AIR_REF 2, SCANIA_EMS_2089_AIR_REF 3, SCANIA_SMS_6_REF 32, SCANIA_SMS_3_REF 3, SCANIA_ICL_LEGACY_REF 9. Total 465 server candidates. Separate Kotlin catalog to avoid further growth of main initializer.
- EMS https://td-truck.ru/ems-kody-neispravnostey-blokov-upravleniya-dvigatelem-scania/: codes 135/136 explicitly separate rail and supply-pressure variants; 151/152 specify approximately 2.5 kOhm at 20 C, and 151 approximately 5 V at disconnected connector. No guessed pressure targets or contacts; high-pressure safety.
- SMS https://td-truck.ru/sms-kody-neispravnostey-blokov-upravleniya-pnevmaticheskoy-podveskoy-scani/: six-number and three-number variants kept separate; height-sensor signal bounds and open-circuit detection ranges identified, not universal norms. Mechanical chassis support required.
- ICL https://td-truck.ru/icl-kody-neispravnostey-kombinacii-priborov-scania/: separate CAN communication faults, exact panel numbers. No automatic application by vehicle model. Regression tests and workshop tags, TechBase references added. CI and production import not confirmed.

## R6 — injectors, EGR, NOx and DPF

- 75 additional scoped records; total 540. Explicit source rows checked for nine-number rail EMS, five-number supply EMS, PDE four-number EMS, and EEC3. No new automatic model matching.
- Sources: https://procarmanuals.com/ems-scania-engine-control-unit-fault-codes-list-dtcs-11-642/ ; https://procarmanuals.com/ems-scania-engine-control-unit-fault-codes-list-4505-4942 ; https://procarmanuals.com/ems-scania-engine-control-unit-fault-codes-list-5120-6149 ; https://procarmanuals.com/ems-scania-engine-control-unit-fault-codes-list-50178-65532/ ; https://procarmanuals.com/ems-scania-engine-control-unit-fault-codes-list-11175-50177/ ; https://www.kodtruck.ru/sca%2047.htm.
- Separate injector electrical and calibration DTCs; 0.4–0.6 ohm PDE coil only for listed blocks; EGR T124 8% fault threshold distinct from <1% adapted check. Informational NOx records are not component failures and are not manually erasable. No forced regeneration or emissions bypass.
- Added regression assertions and source links. CI and production import unconfirmed.

## R7 — modern model coverage (2022–2026)

- 86 new model/system candidate references across six exact selection labels; six corresponding TechBase source links. R-series 2024+ TMS2 entry corrected to TMS3 as listed by current source. G-series 2024+ retains both TMS2/TMS3 candidates where explicitly listed.
- Public catalogue documents ECU families, not exact installed blocks or DTC semantics. No new modern DTCs or measured limits claimed; total DTC candidates unchanged at 540. Editorial safe preliminary checks accompany each new model/system reference; no auto matching to old codes. Source URLs:
  - R Euro 6 2024+: https://www.jaltest.com/en/coverage/1/6/23170/truck-diagnostics/scania-/r-series-euro-6/
  - S Super Euro 6 2024+: https://www.jaltest.com/en/coverage/17/1/6/23206/kamioni/scania/s-series-super-euro-6/
  - G Euro 6 2024+: https://www.jaltest.com/en/coverage/17/1/6/23169/cami%C3%A3o/scania/g-series-euro-6/
  - G Super Euro 6 2024+: https://www.jaltest.com/en/coverage/29464/1/6/23204/camion/scania/g-series-super-euro-6/
  - R420 Super 2022–2024: https://www.jaltest.com/en/coverage/17/1/6/18417/kamioni/scania/r-420-super-euro-6/
  - G500 Super 2022–2024: https://www.jaltest.com/en/coverage/29464/1/6/18415/truck/scania/g-500-super-euro-6/
- Updated regression tests; not executed. PR CI still not confirmed; no merge or production import.

## R8 — exact-code and ECU-part search in model workshop

- Scania-only default in selected Scania workshop; other brands remain manually available by disabling the filter. Exact code and seven-digit part number narrow candidates, preserving full display format and overlapping families. 15 previously documented part-number-scoped families, 59 distinct ECU numbers. No new DTC or factual compatibility claims.
- Click a candidate family to open the existing code card with scope, source and existing repair resolver; no automatic choice across families. ECU-profile screen shows matching reference families without changing the profile verification state. Unknown part gives no matches, and clearing the filter restores manual access to old unnumbered editions.
- Tests cover EMS 135 rail versus supply, GMS/RET shared part, exact formats, invalid inputs, system isolation and existing repair bridge. Tests added, not executed; APK/UI runtime and CI unverified. No entitlement or live diagnostic changes.

- Static cross-check exposed E004 in both Opticruise 1995 and EMS-S6; added explicit collision regression for both families and system separation. Candidate count label distinguishes additional filters.

## R9 — Scania structured repair cards

- All 540 existing Scania candidate rows retain their original code-specific description and editorial checks in the existing repair-card resolver. 93 exact family/code keys have structured measurement or contact fields; 82 with measurement/threshold fields, 34 with contact references. Remaining cards keep source-specific text and orientation; no invented numeric values or pins.
- Values reorganized from R1–R6 catalogue entries. No new DTC, independent source verification, live vehicle, or factory original page review. Scope, source and threshold wording preserved. Duplicate code strings stay separate by family.
- Integrated existing MiniFullRepairCatalog and MiniRepairSnapshotBridge with Scania format guard. Regression tests added, not executed. Server import and subscription presentation not verified or changed.

## R10 — BMS wheel circuits and APS

- 56 BMS keys for 2065508 / 1475154 / 1475157 (17–28, 33–44, 49–60, 65–76, 81–88); five wheel positions. Only visible source codes, not extrapolated to a right third axle or other EBS generations. Six APS additions (27, 28, 357, 743, 759, 770) for existing six-number scope. Total 602 candidates.
- Sources: https://td-truck.ru/bms-kody-neispravnostey-blokov-upravleniya-tormozheniem-scania/ ; https://td-truck.ru/aps-kody-neispravnostey-sistemy-snabzheniya-vozduhom-scania/. BMS 44 has inconsistent resistance units in the source, so no numerical resistance given for that code. Structured measurements added for 46 exact keys; no guessed connector pins. Exact ECU-number filter extended by three numbers. Static validation confirms 62 new rows match server candidates, all 602 keys unique and structured measurement text matches the corresponding row. Regression assertions added but not executed; CI, original OEM manuals, APK and production import unverified.

## R11 — cab climate and heater controls

- 46 new exact scoped candidates: CCS/ACC 23 (1–14, 16, 18–25), AHS/CTS 22 (1–22), APS 50. Total 648. Added 10 ECU part numbers, 2 scoped families and 8 structured measurement/condition cards (147 total). Sources: https://td-truck.ru/ccsacc-kody-neispravnostey-sistemy-klimat-kontrolya-scania/ ; https://td-truck.ru/ahscts-kody-neispravnostey-upravlyayushchego-bloka-dopolnitelnogo-podogrevatelya-scania/ ; https://td-truck.ru/aps-kody-neispravnostey-sistemy-snabzheniya-vozduhom-scania/.
- Full source text reviewed: BMS 17–28, 33–44, 49–60, 65–76, 81–88; no further right-third-axle codes in this page. BMS 44 resistance discrepancy remains omitted. CCS/ACC 10/12 wording for short-to-ground threshold is ambiguous; no 0.1 V threshold imported. Source-supported reference voltage and DTC recording conditions kept distinct. No guessed pins or codes.
- Static check: all 46 rows match JSON source and text; 648 unique scoped keys; 8 measurement excerpts present in matching descriptions. Tests added/updated, not executed; CI, APK, OEM validation and production import unverified.

## R12 — internal heater ATA and instrument cluster ICL

- 63 new candidates: 34 ATA (five part numbers), 22 ICL (six part numbers), 7 legacy ICL (existing scope). Total 711. 21 structured measurement/condition cards, 15 with explicit contact references; 168 structured cards total. 20 part-scoped families, 83 distinct part numbers.
- Secondary sources reviewed in this stage: https://td-truck.ru/ahsata-kody-neispravnostey-sistemy-dopolnitelnogo-vozdushnogo-podogrevatelya-scania/ ; https://td-truck.ru/icl-kody-neispravnostey-kombinacii-priborov-scania/. Separate ATA 1/2 thresholds; 18 V glow plug and motor not connected to 24 V; electrical tests only after isolating components and confirming wiring. ICL 777 explicitly bus-specific; ICL 786 source has incomplete details. No BWS/COO/VIS-specific DTC expansion claimed; ICL communication with VIS is not a VIS fault table.
- Static check: all 63 new rows match server description and source; 711 unique scoped keys; 21 structured entries derived from exact rows. Tests added/updated, not executed; CI, APK, OEM validation, live communication and production import unverified.

## R13 — BWS, VIS/CUV and COO

- 87 source-scoped additions: 26 BWS1, 54 VIS/CUV and 7 legacy COO. Total 798 candidate rows. 37 new structured cards (32 measurement/threshold, 6 circuit/component references with overlap); 205 structured cards total. 22 part-scoped families, 93 ECU numbers.
- Sources actually consulted: https://acu.su/code/scania/44.html ; https://acu.su/code/scania/43.html ; https://publish-prod.bbp.aem-cloud.scania.com/trucks/en/help/searching-for-information/terms-and-abbreviations.html ; https://errordtc.com/en/scania/bws ; https://td-truck.ru/coo-kody-neispravnostey-koordinatora-scania/. BWS code list independently cross-checked. OEM terminology distinguishes BWS from BCI; no automatic model assignment. No inferred connector contacts. BWS 1 ambiguous supply threshold omitted; VIS/CUV 7 conflicting position note explicitly flagged; narrower VIS/CUV 38 excluded, lamp and wiper threshold exceptions preserved for 1482564/1527199. Values are recording thresholds, not operating limits. Original pages of OEM service procedures not verified.
- Static check: all 87 Android/JSON descriptions and sources match; 798 unique scoped keys; 37 structured fields match the originating rows. Regression tests updated but not executed; CI, APK, production import and subscription presentation unverified.

## R14 — integrate main into Scania feature branch

- Merged main snapshot c2b38e3d47d8fd4041c11a8b598c58665cde4dfd into feature snapshot 43ae45350242de563a0cecfebe0412bbbbbb197e without changing main. Preserved Denso/Hino/Fuso additions (143 bulletin records, 15 family references, four TechBase sources), six overlapping files reconciled; six main-only files copied (one additionally updated for combined coverage).
- Recomputed aggregate regression expectations: 3047 bulletin records, 459 model/family references (including existing special references), 1508 model positions, 152 models with linked evidence (main 141 + ten newly named Scania models + one 4-series scoped link). Scania remains 798 candidates; 126 additional unique selection labels and 118 additional component references.
- Static merge only; CI and runtime tests not executed. Main is not merged from this branch.
