# Hino R4 — model applicability and workshop bulletin research (2026-12-07)

Scope: expansion of #394, coordination #432. This is source-backed research for the shared TechBase/Mini pipeline, not published DTCs or a diagnostic driver. Existing Japanese Denso R2 retains its 87 Hino code records; R4 adds 23 scoped bulletin observations (20 distinct literal code strings, not 20 proven new unique DTCs). A bulletin observation is not always an exact OEM definition. The source text is paraphrased; reuse and source review remain required.

## Japanese market model/engine matrix

Source: [Jaltest Hino Japan coverage](https://www.jaltest.com/ru/pokrytie/17/1/943/camion/hino-japan/). Third-party coverage is evidence for a selection candidate, not vehicle compatibility or permission to replicate a proprietary scanner. Years are the catalogue coverage intervals; an open end is not a guarantee of 2026 applicability.

| Series | Catalogue generation | Engine | Market |
|---|---|---|---|
| Dutro/300 | BDG/BKG/BJG, through 2010 | N04C | JP |
| Dutro/300 | SDG/SJG/SKG/SQG/TDG/TKG/TSG, 2011–2016 | N04C | JP |
| Dutro/300 | 2KG/2PG/2RG/2SG, 2017 onward | N04C | JP |
| Dutro/300 EV | 2022 onward | electric; no diesel DTC assignment | JP |
| Ranger/500 | ADG/BDG/BJG/BKG, through 2010 | J05D | JP |
| Ranger/500 | ADG/BDG/BJG/BKG, through 2010 | J07E | JP |
| Ranger/500 | ADG/BDG/BJG/BKG, through 2010 | J08E | JP |
| Ranger/500 | LDG/LKG/QKG/SJG/SKG/TKG/TQG, 2011–2016 | J05D | JP |
| Ranger/500 | same interval | J05E | JP |
| Ranger/500 | same interval | J07E | JP |
| Ranger/500 | same interval | J08E | JP |
| Ranger/500 | 2DG/2KG/2PG, 2017 onward | A05C | JP |
| Ranger/500 | same interval | A09C | JP |
| Ranger/500 | same interval | J08E | JP |
| Profia/700 | BDG/BKG, through 2010 | A09C | JP |
| Profia/700 | KS/PK/ADG/BDG/BKG, through 2010 | E13C | JP |
| Profia/700 | LDG/LKG/QDG/QPG/QKG, 2011–2016 | A09C | JP |
| Profia/700 | same interval | E13C | JP |
| Profia/700 | 2DG/2KG/2PG/2RG, 2017 onward | A09C | JP |
| Profia/700 | same interval | E13C | JP |

No inferred early 1990s year ranges. Older Ranger/Profia/Dutro models require primary chassis/engine references before assigning codes. Russian-market selection must not inherit NA or JP ECU definitions based on model name alone.

## Russian-market configuration evidence

Dealer sources (secondary evidence, verify VIN/engine plate; no assumed ECU calibration):
- [300 7.5 t](https://hino-toyota.ru/hino/300/7-5-t/specification.html): N04C-UT.
- [500 12 t](https://hino-toyota.ru/hino/500/12t/specification.html): 7.684 L six-cylinder common rail, SCR, 260 hp.
- [500 GH 18 t](https://hino-toyota.ru/seriya-500/specification.html): 7.684 L six-cylinder common rail, SCR, transmission options MX06 and ZF 9S1110.
- [500 FM 26 t](https://hino-toyota.ru/hino/500/26t/specification.html): chassis FM1AL7D and FM1AN7A, 8.866 L six-cylinder common rail, SCR.
- [700](https://hino-toyota.ru/hino-toyota-700): heavy-duty family, FS tipper listed; exact engine/ECU identification still needed.
- [Russian chassis supplier list](https://holding-nvz.ru/katalog/harakteristiki-shassi-hino): XZU730L/N04C-WM/AISIN RE61; GD8JMUA/J08E-WB; FM/A09C-UR/M009 OD; 500 18 t/J08E-WA/M009DD; 700 8x4/E13C-WR. Supplier also labels CLW6040XLCC and CLW6062XLCC as 700 with J08E-WB; classify these as supplier-listed special/import variants, not canonical Japanese Profia engine assignments. Do not copy questionable mass/axle combinations into the canonical catalogue.

## Workshop cards: bulletin scope, initial checks and limits

Eight primary bulletin families as mirrored in HTML (NHTSA communication IDs; source rights review before publishing). Russian summaries are editorial and do not reproduce the repair manuals.

| Source and applicability | DTC | Safe first step / workshop evidence |
|---|---|---|
| [TT-16-007 / 10119453](https://oemdtc.com/tsb/10119453/), NA Conventional MY2011–2017, COE MY2013–2017 | P0087, P016F, P20DE, P20DF | Look for fuel contamination and filter restriction before expensive part replacement. Conventional MY2015–2017 has an additional filter in the bubble separator; COE does not. Do not open pressurized fuel rail. |
| [10231440](https://oemdtc.com/tsb/10231440/), selected NA J08 Conventional MY2011–2021 | P2201, P229F, P20EE, P2BAE | Cold-start condensation at NOx probe is a documented failure mechanism. Identify upstream/downstream location; verify actual readings and applicable VIN bulletin, do not assume SCR catalyst is defective. |
| [10231442](https://oemdtc.com/tsb/10231442/), selected NA J08 Conventional MY2011–2021 | P2002, P244B | Changes in fuel injection and incomplete regeneration can accompany filter damage. Review injection and regeneration history; do not request forced regeneration based on code alone. |
| [SB-18-019 / 10145228](https://oemdtc.com/tsb/10145228/), NA J08E Conventional and J05E COE | P2458 | Updated diagnostic procedure includes carbon inspection/cleaning. Full workshop procedure and ECU edition required. |
| [SB 26-004 / 11035969](https://oemdtc.com/tsb/11035969/), NA COE MY2015–2020 | P0299, P0046, P2002, P2459, P2463 | Check charge-air inlet hose condition and installation (turbo outlet to cooler). Oil traces/noise can accompany a leak; let engine cool and stop before inspection. |
| [SB-14-012 / 10116083](https://oemdtc.com/tsb/10116083/), NA J08 NE8J/NJ8J/NV8J MY2015 | P0421 | Check calibration and bulletin eligibility before catalyst replacement. Authorized ECU procedure only; Mini must not perform unverified reprogramming. |
| [10117700](https://oemdtc.com/tsb/10117700/), NA J08 Conventional MY2016 | P2148, P2151, P026C, P026D | Possible erroneous DTC registration addressed by a software bulletin; verify exact calibration and actual symptoms rather than automatically changing injectors. |
| [167-R2408-1 / 11006074](https://oemdtc.com/tsb/11006074/), selected NA S-Series MY2022–2024, Isuzu 4HK1 5.2 L, IE1 | P2201, P20EE | Calibration issue documented for ECM/DCU. Keep separate from Hino J08 and N04C; verify VIN and campaign eligibility. |

Additional research leads, not new imported rows: [10117695 P20EE diagnostic revision](https://oemdtc.com/tsb/10117695/), [10117697 P2201](https://oemdtc.com/tsb/10117697/), [10184839 P207F](https://oemdtc.com/tsb/10184839/?pg=1), [10159331 multiple J08E troubleshooting revisions](https://oemdtc.com/tsb/10159331/), [10118078 VNT link rod campaign](https://oemdtc.com/tsb/10118078/). Require exact applicable edition before extracting thresholds or pinouts.

## Intake contract and remaining work

- Candidate file: `server/data/dtc-candidates/hino-tsb-r4-20261207.json`. Key protocol/make/ECU/variant/code, with bulletin scope and locator. Distinct scopes are not inflated into new universal DTC counts. The ENGINE BULLETIN REFERENCE label denotes evidence type, not a physical ECU identifier.
- Do not use the notes in this file as universal code definitions; review and reconcile against existing exact Denso records before shared DTC publication.
- For each Russian/JP VIN variant obtain manufacturer documentation, actual ECU part number and calibration, DTC format, system applicability, and confirmed diagnostic route. ABS/VSC, transmission, body, SCR/DPF and engine remain independently scoped. Missing wiring/connector/pin/supply/resistance thresholds remain unknown, not generic guessed values.
- No changes to Kotlin UI, catalog or protocol; shared publishing, offline snapshot and live Mini validation still outstanding (#394). No real device tests or automatic repair operations.
