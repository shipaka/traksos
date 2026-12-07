# Iveco Eurocargo 2008 — CDP+ 3201 field failure, 07.12.2026

Refs #447 and #432. Owner confirmed physical Iveco 30-pin connector via adapter. Three cumulative v6 support archives contain seven distinct sessions. No personal identifiers or original archives committed.

## Observed
Seven SPP connections (851–1807 ms). Every sequence: *20A -> *CDP+, *201 -> *3201, *607 -> *1, *65B_{6E|3B}_{250|500} -> *!, then *607 -> *1. No explicit *608V DM1/DM2 request sent. No ECU fault list or live parameters. The exact negative reply establishes an adapter response, not the underlying cause. The existing firmware audit CDP_J1939_DM1_PILOT_2026-12-07.md notes that 65B initialization itself may request FECA.

## Cable and ECU evidence
- Iveco Eurocargo Tector service manual Print 603.93.183, February 2003, II.39, figure 32: EDC K pin 2 (wire 2298), ABS K pin 4, immobilizer K pin 12, CAN H/L pins 21/22. Earlier generation; applicability to exact 2008 vehicle still requires matching documentation. https://s7609befdab33e790.jimcontent.com/download/version/1631823457/module/7046724213/name/Iveco%20EuroCargo%20Electrical%20Service%20Manual%202003.pdf#page=79
- Published cable map has Iveco CAN 21/22 -> CDP+ 11/12 and EDC K -> CDP+ 2. Other reported cables differ; do not infer actual continuity. https://docs.xn--80aajcuv3afm.xn--p1ai/reference/useful-articles/modification/pinouts ; https://www.elektroda.pl/rtvforum/topic3399146.html
- FCAR Bosch v6.91 coverage, p.31, lists EDC7UC31_K-line and EDC7UC31_CAN as distinct profiles; not proof of exact installed ECU or Autocom commands. https://oss-public.fcar.com/public/car-file/a7/cf/cardb/diesel/bosch/v6.91/plfunc.pdf#page=31

## Implementation and next gate
Classify exact negative initialization response separately from absent reply and present actual likely cable/protocol issue, without reporting ECU diagnostics or changing live command allowlist. Do not auto-transmit on candidate pins 11/12 or K-line until actual cable mapping, ECU variant and CDP+ firmware route selector/initialization are verified. Next: reconcile authorized original read-only EDC7 UC31 session and existing KWP code; verify exact cable continuity with disconnected unpowered cable, match vehicle wiring. Confirm successful read and teardown before enabling. No DTC clearing until separately verified.

## Follow-up implementation
FW3201 supplied HEX SHA256 d4c16822e41d852684464759f47d226f8ecc34569f0586ff7b3a5c20d34392dd checked locally. LLVM Thumb disassembly confirms nibble extraction 0x0803C382 and 0x0803C38A, passing both bytes at 0x0803C428–430 to 0x08001F94; indexed selector branches for pin values 11 and 12 are present. Added BC at 250/500 to existing explicitly user-confirmed pilot route list, not enabled by default. This is static syntax and selector evidence, not actual cable, electrical or ECU validation. The owner reports both PC Autocom units failed all ECU reads using the same powered cable, so the common cable/vehicle wiring remains an independent blocker. Added separate KwpReadSession core with physical frame encoding/checksum, explicit fast/5-baud mode delegated to the transport, single read-only service, reply matching and teardown. No CDP+ K-line initialization command or Android port binding yet; no live K-line read claimed. Synthetic regression cases added. No clearing or writing. 
