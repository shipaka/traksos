# Autocom truck driver — stage 2, 2026-12-03

Owner priority: software first, first KamAZ read-only test, no extra custom hardware purchases.

Reviewed:
- https://github.com/smooker/obd/blob/main/HOWTO.md — ASCII envelope and explicit electrical risks.
- https://github.com/smooker/obd/blob/main/ANALYSE.md — binary USB capture of a Mitsubishi 4N13 session. The later section records a longer CAN setup than the earlier truncated trace. The source still identifies incomplete cold-start capture, uncertain field semantics and no verified truck client. Its service labels are hypotheses, not a normative UDS spec.
- https://autocom.se/en/manual/software — manufacturer hardware configuration and Bluetooth connection instructions, not a public CDP+ command API.

Implemented: independent bounded envelope classifier with separate TX/RX framing; standard destination-specific J1939 DM2 request representation; standard UDS ReadDTCInformation request representation; DM1, DM2, CAN capture and UDS decode delegation into existing Android report path. J1587 existing decoder retained. Seven new synthetic unit tests. No proprietary implementation copied. Request objects are pure values, not passed to RFCOMM or adapter hardware.

Remaining blockers: exact CDP+ 29-bit CAN channel configuration, initialization/teardown, relay and cable mappings, response envelope and firmware variation; no validated KamAZ session. Existing CDP+ metadata-only allowlist and live ECU gate unchanged. Do not copy 11-bit passenger-car setup or its checksums into a truck profile. No automatic scans, writes, security bypass, clear or actuator tests. No claim that CDP+ and all Delphi clone revisions are identical.

Build: draft PR #446. Latest changes not verified by CI at time of writing; no physical test, no APK release, no merge. Existing paired Bluetooth check and offline diagnostics can be used after successful debug APK build. Real ECU reading is not available in this package.
