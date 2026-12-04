# R23 — RSSplus pressure, stability and configurable I/O evidence (2026-12-03)

Research only. Continued R21/R22 on the same board-independent reference track, no Android/UI/APK/firmware/server changes.

## Source and verification
WABCO MM0888, edition 1 version 1 (03.2020), https://www.wabco-customercentre.com/catalog/docs/mm0888_web.pdf . Printed pp57–68 (zero-based PDF indices56–67) opened and visually inspected individually. Recorded 73 explicit SID/FMI pairs with printed page references in research-data/wabco-rssplus-sid-fmi-r23.json. This packet is a page-linked numeric index, not a fully translated DTC dictionary. Group-level Russian headings are original editorial summaries. No repair instructions or original descriptions copied. Counts: 17 modulator pressure/redundancy, 7 load/brake wear/redundancy braking, 15 pressure measurement, 5 lateral acceleration, 29 configurable GIO/related I/O. Both preceding JSONs fetched from branch and parsed: 71 distinct prior pairs; R23 73 distinct pairs, zero overlap, combined 144 distinct displayed SID/FMI pairs for this specific system only.

## Interpretation risks and examples
- SID 59 FMI 12: pressure difference on external modulator; SID 59 FMI 15: remaining pressure (p58). Not automatically a defective sensor.
- SID 62 FMI 11: residual pressure, whereas SID 78 FMI 11 refers to an interrupted circuit (pp59,62). Do not use a generic FMI dictionary instead of the scoped OEM definition.
- SID 75 FMI 12: brake lining wear (p60); SID 76 FMI 14: operation using redundancy pressure, ABS still active (p60). Do not infer the vehicle is safe to drive from that text.
- SID 88 group: acceleration sensing/installation position (pp62–63).
- SID 90–97: freely configurable GIO functions 8–1 respectively (pp63–68). A specific attached device must not be inferred without the trailer configuration. SID 99 FMI 11 refers to missing component parameters (p68), not generic component failure.
- Preserve exact source page and SID namespace. No inferred MID, J1587 wire encoding, J1939 SPN alias, or CDP+ read route. RSSplus 2S/2M/4S/2M, not TEBS E or universal WABCO.

## Handoff and next work
R23 is non-importable research data; individual localized definitions, source rights, exact system applicability and shared-catalog deduplication/review remain necessary. #394 remains the common publication path. No import to #395 in this stage. Next unreviewed consecutive printed page p69; p101 previously reviewed in R21; do not duplicate that page. Existing CDP safety and live-read gates unchanged. No new vehicle commands, tests, production merge or deploy.
