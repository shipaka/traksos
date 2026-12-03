# CDP+/DS150E truck protocol search — 2026-12-03

Owner requires Android-only operation through existing Autocom, no custom hardware.

## Evidence map
- https://github.com/smooker/obd/blob/main/ANALYSE.md and https://github.com/smooker/obd/blob/main/tools/ds150e_lib.c: observed ASCII command/response family, metadata and passenger-car setup. GPL-3.0 project; no code copied.
- https://github.com/smooker/obd/blob/main/TEST_RUN.md: author reports Bluetooth SPP connection with Mitsubishi ASX 4N13, session close and 11-bit CAN configuration on 2026-04-30. Parameter values were frozen; adapter status is not independently verified empty DTC list. No verified truck route.
- https://github.com/smooker/obd/blob/main/firmware/DS150E_FIRMWARE.md: short 66A 29-bit OBD examples and J1939/J1587 strings, not executable J1939 specification.
- https://github.com/AristarhUcolov/universal-diagnostic-tool/blob/main/docs/ADAPTERS.md: explicitly unsupported CDP+/DS150E/Snooper.
- https://github.com/autocom-diagnostics/autocom-vehicle-diagnostic: generic UDS/ISO-TP, no CDP+ compatibility established.
- https://motorcarsoft.com/viewtopic.php?f=214&t=27375: forum post 2026-11-26 describes AutoCow Android/Rust client, firmware 3201, based on 2021.11; few vehicles tested, no public SDK/source or truck session verified. Replies on 2026-11-28 indicate private distribution. Do not install unverified binaries or assume lawful redistribution.
- https://autocom.se/en/passthru: official J2534 solution describes ICON, no CDP+ Android SDK established.
- https://autocom.se/en/contact-us and https://autocom.se/en/about-us: manufacturer public contact info@autocom.se; possible authorized technical partnership inquiry. No request sent.
- https://www.scandoc.org/en/sddev.html: documented Android J2534/ELM API for ScanDoc hardware, not compatible evidence for existing CDP+; alternative only if owner chooses later. No purchase recommendation or architecture change.

## Missing evidence, not missing generic J1939 knowledge
Exact CDP+/DS150E firmware and cable-specific physical channel mapping, 29-bit J1939 initialization, request/receive encoding and complete teardown. No full public verified truck wire specification found after multilingual searches (English, Russian, Chinese) and official sources. The public ASCII command family is only partial. Do not fabricate remaining parameters, replay passenger-car sessions on a truck, or infer safe commands from firmware strings.

## Next action that can resolve the blocker
Obtain one authorized, complete truck read-only reference exchange from a working client for the exact existing adapter/firmware/cable and ECU, or request the vendor's integration documentation for a read-only Android J1939 API. A legitimate mobile reference client could avoid a PC if actually available and truck-compatible; its availability and support are not established. One-time research evidence is distinct from the final Android-only workflow.

This search adds no live driver code. PR #446 remains draft; head 3a6c30ea8be40ac607c4f5fc60cc55f058a4ae5d was in CI when checked. No ECU read, hardware test or merge claimed.
