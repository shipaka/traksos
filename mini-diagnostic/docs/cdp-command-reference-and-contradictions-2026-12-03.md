# CDP+ command reference and contradiction register — 2026-12-03

Purpose: source-indexed engineering reference, not a TX whitelist, operational script, or verified compatibility catalog. Main target stock firmware FW3201 on Android SPP. Preserve every unknown. Do not copy GPL implementation into proprietary app. No firmware modification, auto scanning, ECU writes or tests.

## Sources inspected in this turn
- smooker/obd ANALYSE.md blob dac6dba9838e595f840d238fc774d6e42d4bd52c https://github.com/smooker/obd/blob/main/ANALYSE.md : USB 1622 partial capture Mitsubishi ASX 2014 4N13; text capture truncated at 32B; subsequent binary captures.
- TEST_RUN.md blob 6528d2346cb7a5e3b94d100eaadc5d69d2963094 https://github.com/smooker/obd/blob/main/TEST_RUN.md : 2026-04-30 SPP test on same passenger vehicle, 81 cycles x 9 parameters unchanged, only engine ECU responded. VIN read failed. No truck or trailer coverage.
- tools/ds150e_lib.c blob a2b63bd43875fa822fdab1a02f8ca489d8c90149 https://github.com/smooker/obd/blob/main/tools/ds150e_lib.c : implementation, not independent evidence of success.
- panzut/psa-diagnostika README blob ab742a8d64b96e5d94c85ea91dee02cb2af00b25 https://github.com/panzut/psa-diagnostika : experimental Windows USB PSA, 117 vehicle variants/486 ECU definitions/57 planned CAN profiles not proven communication; Lancia Phedra practical testing; clearing simulated; no K-line/VAN/DoIP, SRS read-only.
- Existing TrakSOS CdpCommandVocabulary.kt reviewed on branch dev/mini-cdp-hardware-evidence-20261203 before this commit; #448 patch. Distinguishes FIELD_3201, CROSS_SOURCE, PASSENGER_PROFILE, IMPLEMENTATION_ONLY, FIRMWARE_HINT, UNKNOWN and effects. Recognition does not authorize TX. Generic prefix matching is recognition only, not validation of syntax, semantics or safety. No code change this turn.
- https://uds.readthedocs.io/en/stable/pages/knowledge_base/service.html and https://udsoncan.readthedocs.io/en/latest/_modules/udsoncan/Request.html : independent UDS subfunction bit 7.
- https://wiki.wireshark.org/CaptureSetup/USB : USBPcap Windows, usbmon Linux.
- Prior hardware inventory and relay source reviews in this PR. No new physical netlist.

## Command index (family level)
| family | meaning/evidence scope | expected response or observation | effect / open question |
|---|---|---|---|
| 20A | name; owner FW3201 field | CDP+ | adapter query |
| 201 | version; owner FW3201 field | 3201 | adapter query |
| 200 | serial; third party | serial text, format varies | privacy; not independently proven on 3201 |
| 203 | voltage in ANALYSE; other source/driver reset warning | numeric variants | reset/status conflict; no automatic query while bus session active |
| 60b / 60bc | observed initiation in passenger capture | 121 | session transition; full effects unknown |
| 607 | session close in passenger TEST_RUN | exact complete acknowledgment unknown | physical safe state not proven |
| 668 / 66A | CAN configuration in selected passenger profiles | ECU identity/ack varies | relay routing/timing/checksum unknown; no truck substitution |
| 608f00 / 608pN / 608_81 | selected existing PSA session/timing/receive references #448 | profile specific | not universal |
| 608_17 / 608_18 / 608_19 | selected passenger DTC read observations | context dependent, 87/88 etc | generic family not safe; never infer empty memory from single ack |
| 608_21 / 608_22 | selected parameter/identifier read | profile-dependent payload | index radix and value validity unresolved |
| 608_10 / 608_31 | session / routine candidates | unknown | state change, not permitted |
| 606 | periodic slot candidate | unknown full acknowledgment | may keep transmitting; stop semantics unknown |
| 609 | direct/request builder implementation | profile dependent | possible TX; no generic request builder authorized |
| 918A-F | self-test strings in FW1622 | OK/FAIL strings | unknown relay effects; bench only after validation |
| 9xx boot/update/reset | prior firmware string analysis | not established | destructive/unknown; not authorized |
| others | unknown | unknown | retain as raw research evidence, never execute |

## Contradiction register — do not silently select interpretation
C01: ANALYSE interprets captured 3E 02 as standard UDS suppress-positive response. Incorrect as standard UDS; independent docs identify bit 7 (0x80). Actual captured service dialect/inner payload unknown, do not rewrite command or replay.
C02: ANALYSE calls *97 index decimal in binary section; TEST_RUN calls it hex, ANALYSE examples mixed. Store original text and source-specific parsing; verify against paired raw request with index >= 0x10 before any decode.
C03: ANALYSE B0-B9 first uses /480 then /100 and describes stored DPF temperature; TEST_RUN calls same indices injector correction. No resolved semantic mapping; quarantine all interpretations.
C04: TEST_RUN reports frozen values and implausible RPM/temp, although transport worked. Do not mark live sensor support. Need matched time-series variation, units, range and comparison with authorized reference measurement. No auto reinit loop.
C05: *88 0 in ANALYSE is init? vs TEST_RUN no active errors. Treat as unclassified context-specific acknowledgment until known request association and independently confirmed positive payload including count. No false clean report.
C06: *203 voltage in ANALYSE vs reset/status risks in previous crosscheck #448; do not promote to unconditional heartbeat.
C07: TEST_RUN response index field and ECU address scan: only engine replied, absence from other ECUs does not prove no faults/no ECU. Do not generalize address offsets or scanning.
C08: *606 checksum reconstruction from truncated frame and *668 tail fields are not universally proven. No generated checksums, substituted IDs or blind retries.
C09: vendor firmware recommendations 1622 dual/3201 single https://docs.xn--80aajcuv3afm.xn--p1ai/installation/multibrand/autocom-delphi-wow/autocom-delphi-2020/ are not identification proof. Do not infer PCB, firmware authenticity or route capabilities from version alone.

## Per-route evidence record required for implementation
Record identity: source URL + immutable blob/capture hash, permission, timestamp, exact firmware and hardware board ID, transport and cable ID (including converter), ECU model/part number/software, vehicle family/years, operation and state. Preserve full raw ordered request/response association, timestamps, fragmentation, expected lengths, radix, framing and source-defined checksum, timeout/error semantics, relay route physical evidence (pins, voltage, driver, settled state and disconnect), preconditions, read-only effects, response decoder and units, teardown and abort behavior, reference outcome, validation grade and unresolved contradictions. Redact VIN/serial from public logs; retain private original separately. Unknown stays unknown. No packet replay, no arbitrary route testing.
For valid read-only operation capture from normal authorized diagnostics on controlled stationary vehicle or isolated bench: full USBPcap/usbmon binary acquisition starts before connection, ends after normal disconnect; no active requests by capture utility. Bluetooth reference and USB may differ; compare exact frames before claiming equivalence. Prioritize J1939 engine read, J1708 older engine, K-line ABS, external-converter trailer route separately. No auto clearing/writes, actuator tests, ECU programming or traffic injection. Require independent hardware routing verification, successful known reference and comparison of actual values, failure/disconnect tests before promotion; exact route scope only. 100% universal coverage cannot be proven from documents alone.

## Outcome
This is a documentation consolidation and contradiction register; no runtime changes, no tests run, no new field commands, no full relay map, no new verified truck ECU connection. Current PR #462 remains draft. 
