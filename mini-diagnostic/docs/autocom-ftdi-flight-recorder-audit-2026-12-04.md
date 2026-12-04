# Autocom — FTDI capture quality and Flight Recorder / ISS semantics — 04.12.2026

Continuation of PR 473; Autocom research only. No additional DTC entries, no newly enabled ECU commands, no driver dependency, no APK changes and no main merge.

## USB capture limitations and new audit

Primary reference https://www.wireshark.org/docs/dfref/f/ftdi-ft.html — documented fields for A/B/C/D TX and RX, line status bits 1..4 (overflow, parity, framing, break). These are general FTDI dissector capabilities, not proof CDP+ has four serial channels. Earlier Wireshark 3.2 uses ftdift rather than ftdi-ft: https://www.wireshark.org/docs/dfref/f/ftdift.html . Do not silently substitute fields from a different version. The current tool expects ftdi-ft (Wireshark 3.4+ according to field reference). Actual USB endpoint and FTDI channel are not interchangeable. The public CDP+ capture describes FTDI/STM32 and potentially distinct endpoints: https://github.com/smooker/obd/blob/main/ANALYSE.md and HOWTO.md; it does not establish a universal channel layout or native binary frame grammar.

Existing extract_autocom_ftdi.py intentionally extracts printable CR-delimited text from channel A only. It can discard non-ASCII bytes and invalid segments. A successful text extraction is not proof of complete capture, and zero text frames is not proof of no response. Existing behavior kept unchanged for backward compatibility. Added audit_autocom_ftdi_channels.py to run before text extraction on a previously filtered, single-device private pcapng. It uses tshark's dissected payload fields, never blindly strips modem status bytes. It keeps A/B/C/D TX/RX counts separate, counts non-ASCII/control bytes (excluding CR), CR bytes, frame truncation, multiple payload fields in a packet, status-only/no-payload-field packets and observed serial line error flags. Counts are not command or response counts; a CR can occur in binary data. No arbitrary binary format is inferred. No raw payload, packet addresses, timestamps, serial/VIN or file path is included in the aggregate output. No automatic replay, hardware access or ECU diagnosis.

Usage (offline, from mini-diagnostic/tools, after authorized capture filtering):
python3 audit_autocom_ftdi_channels.py /private/path/autocom-private.pcapng
If other channels, unexpected bytes or transport errors are present, retain the original private recording and inspect independently before using the ASCII transcript. Missing fields/errors in the dissector or zero counted data cannot establish completeness. Actual tshark integration still requires a genuine capture; synthetic row tests are not proof of native dissector support or live CDP+ behavior.

Added test_audit_autocom_ftdi_channels.py: five tests (separate channels, mixed binary/control bytes, multi-field rows, truncation/status flags, privacy and malformed input). Tests written, not run in this stage. No additional package required besides the existing offline tshark workflow.

## Flight Recorder and live data semantics

Sources: https://autocom.se/en/manual/functions ; historical manual pages 22–24, https://www.manualslib.es/manual/376461/Autocom-Obd.html?page=22 , ?page=23 , ?page=24 ; extended historical manual https://manualzz.com/doc/7074309/autocom-obd-diagnostic-system-user-manual sections 10.4.3/10.4.3.1.
Verified that historical CDP+ supports selecting an ECU and parameters, loading a recording template into VCI, autonomous recording, uploading saved sessions, opening a previously saved session file, and graph event markers. This proves neither a CSV/XML export nor a public file schema. The original file extension and format remain unverified. A template is a configuration of an actual diagnostic session, not a passive raw CAN capture. Do not copy proprietary templates or access protected files. For future offline import, request a user-owned exported session through the official UI; compare file signature, size, version and units with displayed values. Do not infer native format from filename, or run active recording in this stage. No actual user-owned Flight Recorder sample available.

Historic manual distinguishes a combined graph normalized to 0..100% from split graph displaying real units. Do not import percentage-scaled graphs as physical measurement values. It also explicitly warns that large custom parameter groups can reduce sampling frequency and make a changing periodic signal appear constant. This is one possible explanation for apparent constant values in the public smooker CSV (13 of 14 data columns constant); it does not prove that sampling aliasing was the cause. Need controlled simulator values, exact timestamps, expected units, reference report and sample intervals before live-data validation. Stable values alone do not prove invalid data or ECU failure.

## ISS — scan result semantics

Historic Autocom manual section 10.4.7 describes four separate results:
- green: ECU responds correctly, no stored DTCs;
- red: ECU responds correctly, stored DTCs exist;
- orange: ECU identification ambiguous, user selection needed;
- grey: no ECU response.

Keep these as separate logical outcomes (not UI design instruction); malformed/partial transport and unsupported route must remain additional distinct failure categories. Do not infer green from absent frames, failed route, VCI metadata or unrecognized command response. Do not identify ECU solely by adapter model, connector or source address. Historical manual section 10.4.1 also distinguishes permanent/intermittent states and optional frozen data. Section 10.4.2 notes clearing may require model-specific follow-up steps; no automatic deletion implemented. These are product semantics, not wire commands or a requirement to duplicate proprietary UI.

## Integration blocker

At start PR 473 remained open, head 95d45bc8e721e9109e0c7f4131db84ce555e6047, mergeable=false. No merge or automatic conflict resolution attempted; latest CI not verified. Physical CDP+ hardware and actual truck/trailer USB/BT captures remain unavailable. New command sequences for truck or trailer ECU read have not been independently established. Next evidence: compare single-device FTDI capture audit against exact reference read-only report and independent bus capture, then isolate validated response grammar and only later evaluate live transport. 
