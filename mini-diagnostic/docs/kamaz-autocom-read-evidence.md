# KamAZ engine / Autocom read-only integration

Status: Android SPP transport and isolated VCI metadata requests implemented; direct ECU traffic disabled. No vehicle compatibility claim.

## Reviewed public evidence

- https://github.com/smooker/obd/blob/main/ANALYSE.md — USB captures, including a Mitsubishi ASX session, not a KamAZ engine.
- https://github.com/smooker/obd/blob/main/HOWTO.md — limitations of USB text captures, incomplete cold-start exchange, relay risk, no demonstrated general-purpose client.

Observed VCI metadata has both bare-number and flag-prefixed variants; these are candidate observations only. USB syntax does not prove Bluetooth behavior. The public session includes calibration work and is not a suitable reference for a read-only truck implementation.

## Required first truck reference

1. Record the exact Autocom model and firmware, KamAZ model/year, engine/ECU label, diagnostic cable identity, and original software version. Do not record VIN, vehicle registration, personal information, or security credentials in the repository.
2. On a stationary vehicle with suitable workshop precautions, use the original supported Autocom software and the correct documented cable. Select the engine and read faults only; do not clear, calibrate, program or activate actuators.
3. A technician can capture the complete host-to-VCI and VCI-to-host exchange with an appropriate passive capture tool, starting before connection and ending after disconnect. USB and Bluetooth must be identified separately. Retain untruncated timing and direction. Keep raw captures privately and share only reviewed, sanitized technical excerpts.
4. Save the original tool's fault list separately as a reference. If standard SPN/FMI values are present, the existing KamAZ import screen can compare their interpretation. Absence of a response is not evidence that the engine is healthy.

## Enablement criteria

A reviewed profile must match the adapter, firmware, physical cable and ECU configuration; the session setup, channel selection, read-only request and teardown must be established, including transport errors. Test first on an isolated representative bench with electrical measurements. Do not copy a passenger-car initialization sequence or infer relay/pin behavior from an ASCII command name. Only then add a specific bounded read implementation; never expose arbitrary TX, replay of imported commands, automatic ECU scan, or DTC clearing in this stage. Compare real results with the supported original tool. Until that is done, keep the direct ECU read gate closed.

The stand-alone metadata probe is limited to an isolated powered CDP+ without an attached ECU or vehicle. It is not a substitute for this validation.


## Practical USB capture on Windows

Use Wireshark with USBPcap installed (see https://wiki.wireshark.org/CaptureSetup/USB and https://desowin.org/usbpcap/tour.html). Use a dedicated capture interface and select only the Autocom device; avoid unrelated keyboard, phone or storage traffic. On a stationary vehicle with the correct manufacturer cable and a trained technician, use the supported original program for one read-only engine fault session. Capture before connecting and through the normal end of the session. Save locally as pcapng; record the bus and device address from the USB packet details. A device address can change on reconnect.

The new offline helper requires Python 3 and tshark from Wireshark. From mini-diagnostic:

    python tools/review_autocom_usb.py capture.pcapng --bus 1 --device 25 --output private-review

The numbers are placeholders, not actual adapter addresses. If tshark is not on PATH, use --tshark with its executable path. The output folder must not exist. The script filters a local copy, counts endpoints and packet truncation, and computes a SHA-256 digest. It does not expose payloads in the summary, decode the manufacturer's relay setup or establish Bluetooth compatibility. Inspect the summary, then review the filtered capture for sensitive information before any private transfer. Never commit either capture to the public repository.

## Additional sources reviewed

- https://autocom.se/en/passthru — official PassThru support describes ICON, not evidence of CDP+ compatibility.
- https://auto-scaner.com/kamaz.html — independent reference for different KamAZ diagnostic connector and Cummins CM2150C/Bosch MS6.1 configurations; verify against the exact vehicle before connection.

No public, validated CDP+ Bluetooth engine-read driver for these KamAZ ECU configurations was established during this review.


## Extract actual CDP+ frames from the filtered recording

Wireshark documents the separate FTDI interface A TX/RX payload fields:
https://www.wireshark.org/docs/dfref/f/ftdi-ft.html

After the previous filtering step, run locally:

    python tools/extract_autocom_ftdi.py private-review/autocom-private.pcapng --output private-frames

This uses the FTDI dissector rather than treating modem status bytes as serial data. If no FTDI payload is recognized, inspect the capture in Wireshark and confirm device/dissector identification; do not infer missing bytes. It reconstructs CR-terminated ASCII frames independently by direction and records first/last fragment timestamps and completing packet number. It retains a private raw transcript, with a separate count-only summary. Neither a complete frame nor a successful extraction proves that the recording includes a complete diagnostic session. Never upload the raw transcript to GitHub. Review for sensitive data before private sharing. Do not replay extracted commands.


## Prepare larger classic CAN recordings for Android

The Android import accepts at most 512 frames and 16384 characters. For a larger private candump recording, select a single known bus and an explicit time interval containing the complete observed diagnostic exchange, including setup and end acknowledgement:

    python tools/prepare_candump.py private-can.log --bus can0 --start 0 --end 10 --output private-android-can.txt

The times are illustrative decimal seconds relative to the first recorded frame on the selected interface. Choose boundaries from the actual recording. The tool retains DM1/DM2, address claims and all classic transport-control and transport-data frames. It refuses to truncate an oversized excerpt. Unsupported frame formats within the selected window are rejected. The result is a normalized Android text import, not an Autocom-native log. Keep the original recording for independent comparison; filtering and window selection do not establish completeness. No vehicle commands are sent.


## Index the lossless payload recording

The extractor writes `private-payload-chunks.jsonl`, preserving observed FTDI payload chunks including non-ASCII bytes. Keep this file private. The ASCII transcript is a candidate view, not a complete binary decoder.

    python tools/review_autocom_payloads.py private-frames/private-payload-chunks.jsonl --output private-frames/payload-index.json

The index groups observed adjacent chunks by direction and records packet ranges, observed gaps, byte counts, binary flags and metadata-shape candidates. It excludes payload bytes and metadata values. A matching shape does not establish a request/reply association, complete capture or compatibility. Review locally. No commands are replayed.

## Compare isolated USB and Bluetooth metadata

Use private excerpts from one isolated adapter session, preserving observed requests and replies, packet order and timestamps. Do not mix sessions or include vehicle traffic. Save the complete timed Bluetooth report as UTF-8 text.

    python tools/compare_autocom_transports.py private-usb-meta.jsonl private-bluetooth-report.txt --output private-comparison.json

The comparator checks observed device, serial and firmware reply values and formats without including those values in its output. Voltage is excluded from identity comparison. USB and Bluetooth observation limits (10 seconds and 2200 ms respectively) are implementation bounds, not measured adapter specifications. Incomplete or unexpected exchanges cannot establish a match. Matching metadata does not authenticate the device or authorize ECU commands.

## Reconciliation of legacy PR #387

- #540 and #545: shared CAN parser, classic candump import, offline comparison core and NAME evidence.
- #555: recovered offline payload and transport-analysis tools. Extractor, comparator, index and corresponding tests verified byte-identical to legacy versions on main on 2026-12-06.
- #564: bounded directed retransmission and CTS hold support, merged into the existing shared observer rather than adding a second parser.
- #565: offline KamAZ comparison UI and local file selection; pending integration at time of writing.
- #566: source summaries and Cannot Claim ambiguity handling; pending integration at time of writing.

Do not merge the stale foundation branch wholesale. Close the legacy PR only after pending replacements pass CI and are integrated. Physical verification remains separate.
