# Endurant XD — reference and Autocom research, 2026-12-06

- Source: https://productinfo.serviceranger4.com/books/TRTS0960/lang/en-us/section/TS0960FCIndex, TRTS0960 EN-US December 2026-A, fault index.
- 143 FC groups / 877 unique SPN:FMI combinations, separate from HD. Source lists component/function, not a confirmed root cause. Android manual family picker only; no ECU detection or live read.
- Techbase candidate intake mirrors the Android descriptions exactly. No database mutation or automatic publication. Validate from server with `npx tsx src/ops/importSharedDtc.ts data/dtc-candidates/eaton-endurant-xd.json`. Review usage rights and exact TCM revision before canonical publication.
- Autocom research cross-check: https://github.com/smooker/obd/blob/main/HOWTO.md and https://github.com/smooker/obd — independent USB FTDI ASCII reverse engineering, not verified XD/J1939 or truck support. https://github.com/autocom-diagnostics/autocom-vehicle-diagnostic/blob/main/README.md explicitly does not establish CDP hardware compatibility. Do not equate J2534 or UDS abstractions with a validated CDP+ route. No new transmit commands, ECU clear, firmware change or hardware claim.
- Next evidence: paired passive capture on same adapter revision and known reference read-only operation; correlate host frames with independent CAN trace and exact TCM identity. Source review is not hardware verification.
- Structural checks: 877 distinct keys, 143 distinct FC groups; Android regression tests written; CI required before merge.

## December index refresh

Current OEM web index checked 2026-12-06: December 2026-A adds FC 949 (5052:7 and 5052:14); the existing FC 345 (5052:0) remains separate. Updated Android and candidate JSON together. Refined selected translations against index names; the full FC chapter may list conditions differently from the index. No new live ECU commands. Source snapshot is a reference index, not independent hardware validation.
