# Autocom — Android HCI / RFCOMM capture extraction — 04.12.2026

Continuation of PR 473; Autocom protocol research only. No added DTC dictionary entries, new vehicle-side commands, live USB/BT access, APK modifications or main merge.

## Source findings

- https://source.android.com/docs/core/connect/bluetooth/verifying_debugging?hl=en (updated 01.12.2026): Android documents optional full HCI snoop capture, enabled by the user in developer options and effective after Bluetooth restart; btsnooz can extract available logs from a bug report. Default in-memory logs may omit personal data and consequently payload needed for research. Device and OS availability differ. Capture only user-owned/authorized isolated equipment; disable full logging after the session and keep logs and bug reports private, as unrelated Bluetooth data may be present.
- https://www.wireshark.org/docs/dfref/b/btrfcomm.html documents RFCOMM channel, DLCI, frame type, payload length and direction fields. RFCOMM address direction is not the physical direction of an individual packet, and the same ACL can carry multiple logical channels. Do not equate server channel 3 with DLCI 3 or hardcode the previously reported DS150E channel.
- https://www.wireshark.org/docs/dfref/b/btspp.html documents btspp.data, the dissected SPP payload. A missing SPP field may mean no recognized profile or missing setup evidence, not absence of adapter traffic. Do not substitute arbitrary Bluetooth payloads.
- https://www.wireshark.org/docs/dfref/b/bthci_acl.html documents connection handle, connect_in, src/dst Bluetooth address and reassembly information. Handles and DLCIs can be reused. A matching ACL epoch still does not establish that a DLCI was never reopened. User must isolate one actual RFCOMM session, and retain its setup/teardown evidence separately. Missing connect_in/address fields cause rejection, not an inferred direction.
- https://github.com/smooker/obd/blob/main/HOWTO.md and TEST_RUN.md remain the most relevant public CDP+/DS150E evidence located. No newly established truck/trailer sequence. The ELM-oriented project https://github.com/shinyorg/obd and other generic RFCOMM implementations do not establish Autocom command compatibility. No third-party implementation copied.

## Implemented offline tool

tools/extract_autocom_spp.py invokes tshark only on a user-supplied private capture, using documented SPP/RFCOMM/HCI fields. User identifies the local host, the adapter address, ACL handle, connection-start frame and DLCI from the selected recording. No Bluetooth scan, pairing, connection or write is performed. Requires an already isolated recording with one actual SPP session and setup evidence. If mixed endpoint/handle/epoch/DLCI data, truncated packets, ambiguous field occurrences, length mismatch or reversed timestamps are detected, extraction stops; the command-line wrapper deletes its partial private transcript. An input without dissected SPP data is rejected.

TX/RX are derived from known source/destination addresses and kept as separate streams. Reuses the existing CR text framer and produces the same private JSONL schema (direction, start_s, end_s, end_packet, ascii) as extract_autocom_ftdi.py. Existing autocom_command_census.py can analyze either transcript. Binary/control bytes and framing errors are counted, but original capture remains the authoritative evidence; text export is intentionally lossy. No FTDI status bytes are stripped from Bluetooth data. Summary excludes Bluetooth addresses, raw text, serial/VIN and other identifiers. Private transcript may contain these and must not be published.

Run from mini-diagnostic/tools, using values verified privately in Wireshark:
python3 extract_autocom_spp.py /private/path/selected-session.pcapng --host HOST_MAC --adapter VCI_MAC --handle ACL_HANDLE --connection-frame CONNECT_FRAME --dlci DLCI --output /private/path/new-spp-review
python3 autocom_command_census.py /private/path/new-spp-review/private-transcript.jsonl

Seven synthetic tests added in test_extract_autocom_spp.py, covering fragmentation/coalescing, independent directions, privacy, binary/incomplete frames, connection/endpoint guards, length/truncation/ambiguity and ordering. Tests not yet executed in this stage. No native capture or tshark runtime was available to validate the CLI with real SPP data. Real packet reassembly and field availability still require verification. A clean extraction or matching command family counts is not proof of a complete session, ECU read or driver interoperability.

## Next experimental evidence
Obtain private recordings from one physical adapter revision and same reference read-only action over USB and SPP on an isolated bench. Compare exact metadata and prefixes, then complete session shapes and source/response mappings without replay. Correlate with independent vehicle-side bus capture and known reference ECU results. Only then decide whether common command envelopes can be shared across transports. No guessed relay, checksum, bus setup, arbitrary scan or clear-DTC commands.

At start PR 473 head 3937a61fd921abcce9e4c56406cc37b22a56b4ce was open, 40 commits, mergeability not returned (null); prior conflict was reported. Latest CI not verified. Do not merge until conflicts and checks are resolved.
