# SHACMAN / Shaanxi — workshop expansion, 2026-12-06

## Scope and evidence
Selection catalogue: F2000, F3000, X3000, X5000, X6000, H3000, H3000S, M3000, M3000S, L3000, L5000, X3S, X9, H6000, M6000, L6000, H6000e. Model names are not ECU identities or evidence of Russian-market availability. Historical 1990s vehicles and exact introduction dates remain open. No live read/clear is enabled by this change.

Sources: [manufacturer](https://www.shacman.com/), [model index](https://www.shacman-group.com/models/shacman-models/), [6000 series](https://www.shacman.com/product/6000-series/x6000/), [H6000e](https://www.shacman.com/product/6000-series/h6000e/), [H3000S](https://shacmandutytrucks.com/en/trucks), [M3000S](https://createk-center.ru/skhemy/shacman/kody-kabina).

Example observed SX designations (selection research only, no automatic ECU mapping): SX3255DR384, SX3256UR384, SX4255NT324, SX3316DR326, SX5315GJBJT306, SX42584Y323, SX3253M3M39J3840, SX3313M3M39J3660, SX325862354C, SX4259XD4WQ1, SX33195D406, SX42584X384TL, SX4250XC42, SX4257NT324K1, SX4255HT324, SX4259XD4TLQ1, SX4259GE4Q4, SX4259GD4Q2, SX5188ZYS8N501. [Source](https://www.shacman-group.com/). VIN/plate verification required.

## Existing exact-row inventory (base commit)
| Family | Rows |
|---|---:|
| SHACMAN ABS | 74 |
| SHACMAN EBS | 54 |
| Gateway | 18 |
| Instrument cluster | 31 |
| VCU | 17 |
| Brake booster | 18 |
| DMS | 12 |
| ECAS | 36 |
| Total SHACMAN-specific | 260 |
| Weichai EDC17 / WISE15C / WISE10 / WISE13A | 165 / 102 / 60 / 36 |
| Fast AMT | 54 |
| Yuchai CE108 / Delphi / ECI | 36 / 18 / 18 |

These are existing code records, not newly added codes or verified SHACMAN fitments. This change enriches workshop orientation on their exact matches; the Android resolver and TechBase snapshot bridge use the same path. Server publication remains a separate approved operation.

## Original diagram evidence
[WP12 Euro IV manual pp. 41–42](https://shacman-f3000.ru/wp-content/uploads/2023/06/wp12-e40.-rukovodstvo-po-ekspluataczii-i-obsluzhivaniyu.pdf#page=41) visually inspected. p.41 contains the engine harness, p.42 the vehicle harness. Reference connections on ECU A only; use only with matching hardware and diagram. Sensor tolerances, resistance, connector cavity orientation and wire colors not inferred. Six injector output pairs are present in the original diagram; do not measure or energize injectors without OEM procedures.

## Outstanding source inventory
[NBR system index](https://nbru.ru/diagnostika/) identifies WISE11, WISE11-BOSCH, OH6, Yuchai EDC17, BCM, DCM, PEPS, ADAS, TPMS, LKA, BMS, TEL, VCU, ECAS, EBS, brake booster, Fast AMT and more. Source counts are not project coverage; review rights, exact row provenance, duplicates and versions before intake. Prioritize existing gaps in EBS/ECAS and WISE families, then cab, climate, gateways, diesel/gas engines and electric/HV systems. Never import guessed FMI, duplicate P-codes without controller identity, or universal resistance/pins. HV diagnostics require separate qualified procedure.

## Acceptance
Exact scoped match, source URL, original diagram page where available, safe location/test steps, conditional applicability, unknown measurements left empty, no change to subscription or live-read policy. Unit tests included; CI required before main.
