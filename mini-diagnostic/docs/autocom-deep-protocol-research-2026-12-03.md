# Autocom from transport to vehicle: independent research, 03.12.2026

Scope: existing CDP+/DS150E type hardware, Android, trucks and trailers. Research only; no new active commands, no database copying, no change to main, no new DTC count. This follows PR 473 and supplements earlier Autocom source reviews.

## Hardware identity and official integration

- https://autocom.se/en/manual/hardware : current manufacturer documentation distinguishes CLASSIC (formerly CDP+, USB/BT, 6–36 V, 500 mA maximum, currently listed with CARS) from ICON (12/24 V nominal, USB/BT/Wi-Fi, CARS/TRUCKS). Do not assume latest software support on old CDP+ or clones. The current ICON product page/catalogue advertises J2534, DoIP and CAN FD; no basis to transfer these to CDP+.
- https://autocom.se/en/manual/installation : Bluetooth SPP on PC. Android RFCOMM is a transport candidate, not a proof of command compatibility.
- https://autocom.se/en/illegal-piracy : physical identification cues only, not a cryptographic proof. Single-/dual-board hardware must be distinguished by exact revision, not appearance/name or serial alone.
- Historical CDP+ specifications: https://carmod.ru/docs/Autocom/autocom_info.pdf (indexed p.7, not visually checked); candidate list of dual HS-CAN, K/L, J1708, other physical interfaces. No evidence that every aftermarket device implements them correctly.
- https://autocom.se/en/apex-integrations : REST/WebSockets, diagnostic runtime and licensing/security managed by supplier. Ask connect@autocom.se about supported VCI (CDP+, ICON, third-party), Android/local runtime and offline use, truck/trailer systems by market, pricing, commercial redistribution/cache rights, data processing, sandbox, read-only scope and error/result schema. No request sent, no API credentials or contract available.
- https://autocom.se/en/trucks-software and https://autocom.se/en/releases : vendor coverage and update sources, not protocol documentation.

## Public evidence and discrepancies

Source https://github.com/smooker/obd/blob/main/ANALYSE.md and HOWTO.md, README.md, GPL-3.0 repository. Independent implementation below, no third-party source code, encrypted database access, passwords or firmware extraction. Evidence is not official VCI specification. Public April 6 2026 text capture was truncated at 32 bytes and started after connection. April 14 binary-capture section publishes a fuller CAN configuration / session / periodic / ECU exchange sequence for a Mitsubishi ASX only. It is not complete cold-boot evidence, no matching truck/BT capture. April 29 transport notes additionally describe binary response wrapping and two IN endpoints; don't globally assume a single FTDI channel or blindly strip bytes. Need packet lengths, endpoint, direction, time and raw private capture to reconcile.

| Family | Evidence and limits |
|---|---|
| 200 / 201 / 203 / 20A | Metadata observation; bare vs status-prefixed numeric values differ across examples. Existing BenchCapture accepts documented variants; strict AutocomMetadata is narrower by design. Preserve request context, exact prefix and value, never authenticate by these. |
| 60b / 60bc | Observed reply 121, semantic meaning unresolved. |
| 668 | CAN configuration candidate, includes possible bitrate, identifiers, timers, payload and two unknown trailing bytes. Checksum algorithm not established. |
| 606 | Periodic transmission candidate. Published earlier interpretation of checksum conflicts with later complete example; do not generate or replay. |
| 608 | ECU request family; contains mixed service examples, not necessarily read-only. Parameter numbers belong to specific profiles. |
| 609 | Raw frame/session candidate, layout ambiguous in same source. |
| 918A–F | Self-test identifiers reported from strings, not validated commands; may switch hardware. |
| 97/80/88/121/255 and 0/1 | Response prefixes, no universal status semantics. |
| Text errors | Reported cable/voltage/KWP/CAN/keepalive strings; classify as observed messages, not diagnosis. |

Standards cross-check: https://uds.readthedocs.io/en/stable/pages/knowledge_base/service.html and https://www.ime-actia.de/en/vehicle-diagnostics/uds/ . UDS ReadDTCInformation is SID 0x19, positive 0x59; number by status mask subfunction 0x01, list by status mask 0x02. Public project's identification of 0x18 as UDS ReadDTCInformation is incorrect (KWP 0x18 is a separate candidate, not proven here). UDS suppression bit is b7, not bit 1. Its explanation of the 0x3E subfunction is inconsistent. No assumption that the VCI payload is a direct standards-compliant UDS request. 0x30 interpretation is not established; no activation, write or session replay. Source https://akj7.github.io/CANExplorer/user-guide/kwp2000-tp20/ for KWP distinction. Do not copy the Mitsubishi route or request bytes.

## Cable research

Historical distributor references: https://gtspro.eu/en/diagnostic-equipment/136-autocom-trucks-adapters.html and https://www.balticdiag.com/diagnostic-adapters-and-cables/autocom-trucks-adapters . Current catalogue indexed at https://autocomsoftwareupdates.co.uk/wp-content/uploads/2025/08/1746700235-autocom-product-catalogue-version-6-en.pdf : W074062693 ISO 7638 trailer candidate; PDF opening unavailable, not visually verified. Historic 900200693/900200672 ISO7638 candidates, 900200669 VCS/Knorr/Wabco, 900200667/671 Haldex, 900200679 Haldex ABS, 900200661 Volvo, 900200662 Scania/DAF, 900200663/664 MAN, 900200665 Iveco, 900200666 Renault. Verify actual cable label and circuit using authorized documentation, no assumed equivalence or pin mapping. Especially ISO11992 physical interface and converter, not ordinary passive OBD wiring. A cable part listing does not prove access to all ECU versions.

## Implemented offline tool

tools/autocom_command_census.py reads the already extracted private-transcript.jsonl from extract_autocom_ftdi.py. Counts fixed TX families, RX prefixes and known textual messages, validates packet/time ordering and limits, counts invalid/unknown rows. No raw payload/serial/vehicle identifiers in the JSON report; no active I/O, no replay, no pairing, no inference of successful ECU read. No claim that every possible binary frame is supported: extraction currently retains printable CR-delimited frames, binary wrapper requires separate validated decoder. Synthetic unit tests added.
Usage from mini-diagnostic/tools: python3 autocom_command_census.py /private/path/private-transcript.jsonl
Test: python3 -m unittest test_autocom_command_census.py
Existing USB capture filter/extractor and metadata-only Android comparison remain unchanged.

## Physical validation matrix

1. Record genuine model/PCB revision, firmware, USB identity, transport and license. No full serial or VIN in public logs.
2. On isolated powered VCI with approved cable, capture cold startup through authorized software separately for USB and BT; metadata only. Compare exact direction/prefix/timing, not just numbers.
3. On stationary known ECU using manufacturer-correct cable or approved bench, capture one read-only operation separately per route. Preserve original transport, request, response, disconnect and reference DTC report. No relay guesses or automatic retries.
4. Initial profiles: truck J1939 250/500 kbit/s as actually documented, UDS/ISO-TP, legacy J1708/J1587, KWP; trailers WABCO TEBS E, Knorr TEBS G2, Haldex EB+ Gen3, then VIE/SORL. Exact ECU HW/SW, actual physical layer, address and route required. Each is a target, not supported.
5. Establish VCI envelope and response mapping before passing verified ECU payload to existing offline parsers. Require negative/timeout/partial/empty-distinct handling, reference comparison, electrical and disconnect verification. Only approved read-only routes. Clear DTCs is a later separately validated operation.
6. Independent driver with tested per-revision profiles and unknown queue; official Apex API as parallel commercial path. No access-control bypass, firmware changes, third-party proprietary database import or automatic publish.

Current blocker: no physical CDP+ under test, no truck/trailer VCI capture, no vendor API contract. CI not checked in this stage. No new DTCs added intentionally.
