# Hino R1 — source-scoped truck research, 07.12.2026
Master #432, shared TechBase #394, claim #issuecomment-7472541219. Pinned base 1be43d8b522fb0683e889c0bfbd2a2ca69c51bc9.
 
## Inventory
Machine-readable non-importable staging: [hino-truck-r1-20261207.json](research-data/hino-truck-r1-20261207.json).
- 66 N04C-TF (DENSO 00400058E, November 2003, printed pp.38–39) and 70 E13C (00400061E, February 2004, pp.13–17) code references grouped by system. These are selected source-scoped references, not 136 verified exact repair cards.
- 97 J08E North American workshop contents pointers, not code explanations.
- 6 bulletin/code associations (2 WP-23-001, 4 TT-16-007), not universal meanings.
- 239 source/code pairs; 159 distinct literal code strings across sources; no repeated source/code pair. These are NOT 239 unique production DTCs. Nine selection labels/groups: XZU6, XZU7, GD, GH, FM, FS, Dutro, Ranger, Profia. Do not equate name matching with ECU applicability.
- 15 original editorial first-check groups. Unknown group is a hold; no measured values/pinout claims. Rights for redistribution unresolved. JSON deliberately outside server import paths; all rows publish=false.

## Why source scope matters
N04C-TF P0097/P0098 belong to intake temperature No.2 in the 2003 reference; E13C P0097/P0098 refer to EGR gas temperature in the 2004 reference. Same literal code cannot be mapped globally. N04C P0335/P0340/P0400/P1611 list multiple conditions; never arbitrarily pick one. E13C P0907 is transcribed as a numeric pointer, source error suspected; verify revision rather than silently changing it to P0607. P0200 also differs in level of specificity between editions. Do not extrapolate older engine tables to Euro 5/6 or current Japanese imports.

## Source and applicability boundaries
DENSO scanned pages visually checked, 7 total. NHTSA OEM bulletin pages visually checked (WP-23-001 p.2 and TT-16-007 p.1), 2 additional pages. J08E source is workshop index only. Another J08E HTML mirror mentions industrial work-mode switches and machine harness; it is deliberately excluded until application is identified. Russian dealer inventory and Jaltest Japanese model coverage are selection evidence only, not hardware acceptance. URLs and exact locators retained in JSON. No reproduced diagrams or copied repair procedures. Hino coverage is relevant to Russian fleet, but US bulletins remain separate.

## Safety and integration
No automatic importer, no ECU write, no new route, no active bus commands, no UI/subscription changes. No instruction to bypass emissions controls or bridge electrical pins. Exact ECU/software, model years, wiring, component part numbers, reference values and license review are outstanding. Before ingestion: validate source identity and rights, normalize to existing shared DTC schema, deduplicate against main and pending PRs using scope and code (not literal string), review each description and model mapping, test Mini and TechBase from same revision, CI and merge only after required checks. Road vehicles remain unsupported by Mini until separately proven with hardware.

## Validation
Data construction checked code syntax, source/group existence, and uniqueness of source+code. Review of entire repository DTC corpus and CI not yet performed; these are not claimed. 
