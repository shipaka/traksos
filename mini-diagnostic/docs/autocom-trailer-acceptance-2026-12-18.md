# Autocom Bluetooth — trailer read-only acceptance

P0 transport: Android → Bluetooth SPP → Autocom CDP+ → verified trailer cable → ECU. No ESP32 dependency. This matrix is a test plan, not implemented support.

| ECU family | Identity | Physical route | Read DTC | Reference comparison |
|---|---|---|---|---|
| WABCO VCS II | pending | pending | pending | pending |
| WABCO TEBS D/E | pending | pending | pending | pending |
| Knorr TEBS G2/G2.2 | pending | pending | pending | pending |
| Haldex EB+ Gen1–4 | pending | pending | pending | pending |

For each exact ECU revision record adapter firmware, cable identifier, documented physical interface, session initialization and teardown, request/reply association, raw evidence, active/stored status if supported, and reference scanner comparison. ISO 7638 connector alone does not establish protocol or electrical compatibility. Side diagnostic connector requires independently verified pinout and interface. Never substitute J1939 commands for ISO 11992 or proprietary diagnostic services without evidence. No clearing, actuator tests or arbitrary transmission in this acceptance stage. Distinguish no response, unsupported, malformed and explicit zero faults. Stationary vehicle only. A successful SPP connection does not establish ECU support.

Track in #447 and #1973; do not mark accepted until physical verification.
