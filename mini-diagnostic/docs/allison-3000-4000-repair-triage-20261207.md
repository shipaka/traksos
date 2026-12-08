# Allison 3000/4000 — repair triage, 07.12.2026

Scope: Allison transmission TCM, 3000/4000 product families. Gen4 and Gen5/6 are distinct. These are editorial candidate notes for the shared TechBase (#394), not an approved workshop procedure or a live hardware test. Source for Gen5/6: [operator manual, table 6–2](https://capacitytrucks.com/wp-content/uploads/2026/01/Allison-5th-6th-gen-Controls-Manual_3000-and-4000-Series.pdf). Gen4: [TS3989EN, sections 6–85 through 6–101](https://trucktransdiag.com/downloads/4gen.pdf), text verified; page-image access blocked. Do not copy Gen4 pinouts to Gen5/6.

Before any diagnosis: identify TCM generation, transmission serial and vehicle build; save active/history DTCs and operating context. Secure the vehicle; no powered resistance checks, forced shifting or direct power injection. If unexpected gear engagement, loss of drive or overheating occurs, stop operation safely and arrange qualified service.

| Candidate code group (Gen5/6) | Mechanic triage (editorial, not exact OEM limits) |
|---|---|
| P0562, P0880–P0883 | Inspect battery, fuses, grounds, TCM supply and voltage drop; establish vehicle voltage before using its exact wiring diagram. |
| P0602–P0604, P0607, P060C, P0610 | Check supply stability and identification/configuration; do not program or replace TCM based only on DTC. |
| P0708, P085D/P085E, P1790/P1791 | Compare commanded and reported range with vehicle secured; inspect selector wiring and configuration. |
| P070C/P070D | Check actual fluid level per product-specific conditions, then level sensor circuit; do not infer a low physical level from electrical low signal. |
| P0711–P0713 | Inspect temperature trend, connector and harness; exact resistance depends on generation and temperature. |
| P0715–P0717, P0720–P0722, P0725–P0727 | Compare reported shaft speeds, inspect signal path and sensor connector; distinguish circuit faults from mechanical speed mismatch. |
| P0729, P0731–P0736, P076F, P077F | Check fluid condition and recorded speed/gear mismatch; don't force shifts or replace friction packs based only on code. |
| P0842/P0843/P0847/P0848 | Compare electrical switch status with operating context and correct OEM test; do not infer real hydraulic pressure from circuit low/high. |
| P0960–P0969, P0970/P0971, P0973/P0974, P0976/P0977, P097A/P097B | Inspect connector, harness and correct solenoid family; distinguish open/short from performance; do not energize solenoids directly. |
| P0741, P2761–P2764 | Compare TCC commanded state and reported slip; inspect circuit before hydraulic diagnosis. |
| P0989/P0990, P273F, P2742/P2743 | Confirm retarder option, check sensor wiring and thermal context; don't rely on retarder until fault resolved. |
| U0073/U0074, U0100/U0103/U0291, U0400/U0404/U0592 | Check module supplies first, then network topology and messages using vehicle-specific diagrams. No inferred CAN pinout or bus resistance. |

Structured inputs: `server/data/dtc-candidates/allison-3000-4000-gen5-6.json` (153 existing Android definitions mirrored, no aliases), and `allison-3000-4000-gen4.json` (4 generation-specific electrical candidates). Rights review, exact variant and repair evidence verification, publication, offline snapshot and installed APK acceptance remain open. No automatic application visibility or new vehicle-model links are claimed.
