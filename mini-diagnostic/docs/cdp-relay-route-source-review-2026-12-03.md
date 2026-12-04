# CDP relay routing: newly accessible public evidence, 2026-12-03

Research only, not a live configuration. This supplements cdp-hardware-source-inventory-2026-12-03.md. Existing stock firmware remains preferred. No universal relay numbering or GPIO map.

## Newly accessible route list
Source https://element-nov.ru/raspinovka-kabel-delphi-ds150e/ section "Распиновка OBD переходников для Autocom Легковых и Грузовых авто", lines 97–248 as retrieved. Republished OpenECU material, original board revision and measuring method unverified. The author defines index 0 as RE1000, 1 as RE1001 etc.; parentheses are OBDII output contact numbers, final slash values are system categories, not commands or vehicle connector contact numbers.
The truck/trailer subsets contain 46 listed observations (not necessarily distinct): Iveco 30-pin 9, MAN 37-pin 7, Mercedes/VW 14-pin 10, MAN 12-pin 1, Deutsch 9-pin 1, Volvo 8-pin 3, Iveco 38-pin 6, Knorr/WABCO 7-pin 4, Renault 12-pin 5 (Renault category not explicitly truck-only). Generic OBD and passenger routes separate. Do not equate reported K/L labels or trailer cable 7-pin with verified ISO7638 or ISO11992.
Representative reference observations, never commands:
| scope | stated bus | relay indices | stated OBDII pair | note |
|---|---|---|---|---|
| Generic OBD | CAN | 0,7,9,11,16,19 | 6,14 | matches source Deutsch route |
| Generic OBD | K/L | 2,7,8,14 | 7,15 | source numbering only |
| Iveco 30-pin | CAN | 0,6,7,19 | 11,12 | engine/brake categories in source |
| Knorr/WABCO 7-pin | CAN | 0,8,9,12,14,18 | 10,8 | brake category, converter/cable not identified |
Source additionally repeats same trailer mask/pair under K/L; ambiguous, no inferred resolution. No operational import. The list is not a full coil/contact netlist and omits active polarity, GPIO, power rails, sequencing, protection and reset state.

## Independent observations (different hardware)
- https://www.tlemcen-electronic.com/forum/654897-post4.html (2018-12-15) DS150E V3 user reports failed RE6 coil, CAN success and K-line failure, observed RE2/5/6/10 during K/L init and straight 1–16 continuity between his OBD and DB26 cable. Different relay nomenclature; do not merge with RE1000 indices or assume all cables equivalent. No energized probing method adopted.
- https://www.scribd.com/document/406129801/schema-autocom-pdf and https://fr.scribd.com/document/320477854/schema-autocom-1 are public text previews of a schematic; visible designators include MAX4820 U1000/1001/1002, MAX487 U705, SI9241AEY U700/U701, TJA1050T U600/U601, 21 B3GA4.5Z relay labels. Actual graphical netlist not retrieved; exact PCB revision unknown. Distinct from previously reported Darlington-driver/STM8 hardware. Never infer same map.
- https://mhhauto.com/Thread-Autocom-TCS-Delphi-etc-rev-5-0?page=30 posts 262,264,268: third-party reports different K-line layouts, absent connections/false chip markings, intermittent relay contact failures despite coil operation, loss of K-line communication with engine running on an Atego. Anecdotal, not measured population failure rate.
- https://otomotiv-forum.com/threads/dorabotka-odnoplatnika-iz-kitaya-autocom-cdp-delphi-ds150e-instruktsiya.14609/ reports fake/omitted transceiver connections on a single-board specimen. Confirms purchase inspection is necessary; not evidence every clone is faulty.

## Component-level reference verified against manufacturer datasheet
Vishay Si9241AEY doc 70787 rev E 2004-02-16 https://www.farnell.com/datasheets/110322.pdf, pp.2–4 (pin diagram and ratings visually inspected):
pin 1 VDD, 2 TX, 3 active-low CS, 4 active-low FAULT (open drain), 5 GND, 6 K, 7 VBAT, 8 RX. VDD 4.5–5.5V; VBAT 6–36V recommended; input VIH minimum 3.5V, so direct STM32 3.3V output cannot be assumed compliant. Overtemperature and short circuit protection, receive mode when CS high. Never equate component rating with full adapter 24V transient immunity. Unknown if authentic component on any offered sample.
Need exact revision GPIO/signal conditioning, relay-driver bus, reset state and physical mapping before custom firmware. Do not bridge FAULT or disable protection. No active vehicle testing or auto-generated relay commands. No changes to app, firmware, license, CI or production.
