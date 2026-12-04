# Autocom — USB/SPP transcript comparison and timing — 04.12.2026

Continuation of PR 473; Autocom-specific work. No new DTC entries, commands enabled, dependencies or hardware changes.

## Source verification

- https://github.com/smooker/obd/blob/main/HOWTO.md and README.md remain the most directly relevant public evidence: custom ASCII protocol over FTDI, experimental direct Bluetooth client, Mitsubishi ASX only. Rechecked; no independent confirmed truck/trailer sequence found. K-line remains a stated research direction.
- https://wiki.wireshark.org/timestamps and https://www.wireshark.org/docs/wsug_html/index explain that timestamps come from the capture mechanism; resolution is not equivalent to accuracy. USB and Bluetooth captures can have different buffering, host scheduling and timestamp sources. Do not equate elapsed time between host packets with ECU turnaround or synchronize independent sessions by raw timestamp.
- https://wiki.wireshark.org/capturesetup/usb describes URB capture limitations; older text usbmon can truncate payload. https://wiki.wireshark.org/CaptureSetup/Bluetooth describes host-side Bluetooth capture. Different transport packet boundaries do not by themselves establish different VCI command syntax.
- An indexed historical driver overview at https://ru.scribd.com/document/330690356/autocom-txt could not be opened (site challenge). No protocol facts imported from this unverified source.

## Implemented offline comparator

tools/compare_autocom_transcripts.py accepts the common private JSONL output from extract_autocom_ftdi.py and extract_autocom_spp.py. Validates row bounds, exact ASCII frame structure, timestamps and end-packet ordering. Separates chronological windows at each observed completed TX frame, counts RX before first TX, overlapping frame intervals, RX starting before TX completed, windows with no RX or multiple RX. These are observational windows, not proof of request/response pairing. A later RX can still be stale, unsolicited or belong to an earlier operation.

Compares family sequence in exact order. Only if the sequence matches, performs positional comparison of exact TX strings, RX family sequence and nonempty exact RX content. No automatic alignment of differing command sequences; same family may have different arguments, including unknown commands. An identical sequence never authenticates the device, validates a session or proves diagnostic compatibility. Raw strings and identifiers are not emitted. Summarizes minimum/median/maximum first observed RX start minus TX end when nonnegative; not an ECU latency and not a comparison of absolute clocks. The original source capture and extractor integrity summary are necessary to assess loss or binary exclusion.

Usage, after the existing private extraction steps:
python3 compare_autocom_transcripts.py /private/usb/private-transcript.jsonl /private/spp/private-transcript.jsonl

CLI rejects the same file used for both arguments. Keep two real independently acquired recordings of the same VCI revision, firmware, ECU, cable and reference read-only operation. No automatic replay, hardware I/O or remote transfer. Test suite test_compare_autocom_transcripts.py contains five synthetic test cases. Written, not executed: container cannot resolve github.com and the PR connector reported no checks for previous head 4acda33edd92fd90fb3b4fc5338f28d3ce701d3e. No actual paired capture is available.

## Integration state

PR 473 was open with 43 commits and mergeable=false at beginning of stage. No conflict resolution, main changes, APK build or CI trigger performed. The prior regression fixes still need verified Android CI. This stage establishes comparison tooling, not the underlying CDP+ wire protocol. Next physical evidence: same isolated bench metadata exchange by USB and SPP, then one reference read-only truck/trailer operation with simultaneous independent bus capture and known OEM report. Only validated command profiles can progress beyond offline research. No arbitrary addresses, relay switching, write or clear commands.
