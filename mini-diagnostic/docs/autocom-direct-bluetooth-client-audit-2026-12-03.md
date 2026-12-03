# Autocom: independent Bluetooth client and response audit — 03.12.2026

Continuation of PR 473; Autocom only. No new DTC records, no new enabled commands, no hardware I/O or proprietary source redistribution.

## Major new evidence
https://github.com/smooker/obd/blob/main/TEST_RUN.md reports a direct Linux Bluetooth Classic SPP experiment on Mitsubishi ASX 2014 4N13 using DS150E, 30 April 2026. RFCOMM channel 3 and host serial settings 115200 8N1 are observations for this unit, NOT universal Android settings; use SDP and the paired device for discovery. The source reports a session-close candidate (*607) before configuring CAN. A part-number string and responses to parameter queries were observed. It reports one attempted DTC query and interprets *88 0 as zero faults; the meaning is not independently established by this capture. Do not equate *88 0 with a verified empty DTC list. VIN query failed; only the engine route responded in the attempted address scan. No truck or trailer session evidence.

Reviewed source files independently (GPL-3.0; do not copy code into TrakSOS without license review):
- https://github.com/smooker/obd/blob/main/tools/ds150e_lib.c (blob a2b63bd43875fa822fdab1a02f8ca489d8c90149)
- https://github.com/smooker/obd/blob/main/tools/ds150e_lib.h (blob e5183fb1f15ff9e42c04db32a71c856a0c9382f4)
- https://github.com/smooker/obd/blob/main/tools/ds150e.c (blob cf2a0c2e9fc2105e3d7fa319fe3a925cf36866a2)

This is an actual C client, not just documentation. It has transport, metadata, session, raw-command and parameter functions. Important defects/limitations:
1. CAN configuration varies bus/rate/IDs while keeping the observed suffix fixed; neither checksum semantics nor validity for modified fields is proven. Do not use this as a generic truck config generator.
2. Session-close result is not required before next config. A positive byte count is not evidence that an ECU session opened.
3. Command I/O flushes queues before sending, does not verify a complete write, may return incomplete data and stops reading on first CR even if more frames arrive together. Do not reuse the I/O routine.
4. Parameter decoder skips arbitrary reply prefix, uses hexadecimal fixed-width parsing even where documentation describes decimal bytes, and does not ensure full token consumption. E.g. decimal 116 and hex 74 may represent the same request index; decimal 10 is not hex 10. Actual radix may differ for index and payload; confirm per profile. Special B-series formatting not supported by our new parser.
5. The calling function does not compare the returned index against the requested index. Stale/unsolicited responses can be mistaken for current data. No inference of diagnostic success from response byte count.
6. Source contains mixed read/write and hardware-control functions; do not copy or enable them. No firmware or protected database access in this research.

CSV independent check: https://github.com/smooker/obd/blob/main/captures/live_20260430_072226.csv (blob 77af90248103b6f27e381fd4e1da1ca5e2152d72). 81 rows, 15 columns, all rows same width. Timestamp varies; of 14 data columns, 13 have a single unique value and one (p24_b1) has two. Displayed RPM is 5, coolant -23 and intake -36 across all rows; no proof of actual live operating values. Possible snapshot, incorrect profile or decoding. Do not assume the cause. The header calls time_s but numerical scale appears milliseconds; no automatic conversion without evidence. Public capture kept external, only aggregate counts in this journal. No full vehicle identifiers or Bluetooth address stored.

## Transport verification
- https://ftdichip.com/Support/Knowledgebase/an232b_04smalldataend.htm : FTDI full-speed packets have two status bytes per USB packet, not necessarily per URB. A transfer can hold multiple packets. Do not blindly strip two bytes from every captured transfer, or from Android RFCOMM data. Use descriptor-confirmed packet boundaries and known dissector fields; keep other endpoints and binary data as separate unknown evidence.
- https://docs.kernel.org/6.19/usb/usbmon.html : distinguish submission/completion and requested versus captured data lengths. Incomplete payloads cannot serve as full commands. USB and Bluetooth capture formats are independent.
- https://hv.diva-portal.org/smash/get/diva2:214956/FULLTEXT01.pdf : degree project 2004:E16, dated 13 Jan 2005, carried out at Autocom Diagnostic Partner AB; verified PDF page 3 (English abstract). Historic engineering work used recorded vehicle-side CAN and a simulator through NeoVI for ISO 15765, verified on Renault Megane II. Useful precedent for independent observation and isolated simulation, not CDP+ protocol documentation.

## New independent tools
- Updated tools/autocom_command_census.py: exact *607 classification, candidate parameter and DTC query families distinguished, four additional observed text messages. No raw payload exported, no active actions.
- tools/autocom_parameter_observation.py: bounded offline parser for complete CR-terminated candidate *97 frames. Requires exact expected index plus independently established index radix and byte radix (10/16). Rejects wrong prefix, non-ASCII, incomplete/coalesced, invalid or overflowing tokens, wrong index. Returns only unverified payload; no live values, DTC meaning or successful read implied. This is a new independent implementation based on observed syntax, not the GPL client.
- tools/test_autocom_parameter_observation.py: six synthetic tests covering separate numeric encodings, mismatched index, malformed/incomplete data, no false DTC count and command census classifications. Tests written; CI not checked in this stage. New parser is a research utility, not wired to APK or live transport.

## Next actual evidence needed
Collect authorized private cold-start USB/BT captures with exact VCI revision and firmware, then one stationary read-only session each for known J1939 engine, UDS ECU, legacy KWP and WABCO/Knorr/Haldex trailer system. Compare simultaneous vehicle-side trace with adapter-side trace and OEM diagnostic report on an isolated bench. Compare repeated reads against known changed simulator values and nonzero known DTCs. Distinguish stale response, zero confirmed codes, no response, invalid frame, unsupported service and unknown semantics. Record disconnect separately. Until each route is validated, leave active ECU I/O disabled. No guessing relay routes, no broad scanning or replay on vehicle. No new DTCs added; main unchanged.
