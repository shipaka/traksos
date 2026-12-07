# CDP+ / DS150E evidence cross-check — 2026-12-07
Research only. No driver changes, no automatic transmission, no new hardware acceptance. Scope is the Autocom host protocol, not the vehicle model catalog.

## Public source and scope
- https://github.com/smooker/obd/blob/main/TEST_RUN.md — author reports a direct Linux Bluetooth experiment on 2026-04-30, Mitsubishi ASX 2014 4N13 AWD, DS150E, SPP/RFCOMM channel 3, 115200 8N1.
- https://github.com/smooker/obd/blob/main/ANALYSE.md — author reports USB captures 2026-04-06, 2026-04-14 and 2026-04-29.
- https://github.com/smooker/obd/blob/main/HOWTO.md — transport and safety notes.
- https://github.com/Ydjin1984/automotive-protocol-re — separate capture tooling candidate, not CDP compatibility evidence.
- https://pmc.ncbi.nlm.nih.gov/articles/PMC7015990/ — ReCAN vehicle-side traffic, not Autocom host commands.
These are mutable external documents; raw binary logs were not independently downloaded/replayed in this run. Do not copy GPL source into the product; independently implement only verified protocol facts.

## Evidence distinctions
1. The source reports Bluetooth Classic SPP on channel 3 for one unit. Discover via SDP; channel 3 is not a universal default or an instruction to force-connect. USB framing/status bytes must not be blindly applied to RFCOMM.
2. Reported command families: 200 serial, 201 firmware, 203 supply voltage (decimal centivolts in examples), 20A name; 607 close session, 668 configure, 608 parameter/ECU requests, 606 periodic, 609 transport. The final four families and session closure stay research-only until matching hardware/profile acceptance; no automatic sending based on this document.
3. In the Bluetooth test the source reports 81 rounds of nine parameters (729 sample opportunities), invariant values despite a running engine. Distinguish frame receipt from fresh live data. Cache, wrong session, or interpretation remain unresolved; invariant signals alone do not prove a cache. Do not invent decoded units or report this as successful live telemetry.
4. The source reports 23 address attempts and only engine pair 7E0/7E8 replying. ABS/SRS/body success is not established; no brute-force address sweep on vehicles.
5. The source's VIN attempt failed due to active-session support. No verified VIN read.
6. Response 88 0 is ambiguous: ANALYSE describes possible ACK; TEST_RUN calls it no active faults. Do not declare no faults without matching ECU response semantics and a known nonzero-DTC positive control. UDS standard ReadDTCInformation uses 0x19, not 0x18. Do not reinterpret a vendor/KWP-style 0x18 operation as UDS or treat its next arbitrary response as DTC proof.
7. Parameter reply prefix 97 is reported, but index radix differs between descriptions (hex vs decimal). A numeric token such as 10 is ambiguous; use paired request, raw bytes and known indices such as 0x10/0x74 to resolve. No silent radix guessing.
8. B0-B9 formulas and meanings conflict across documents (temperature scale /100 vs /480; exhaust history vs injection correction). Keep raw data only. No transfer to Fuso, Isuzu or other engines.
9. Full 668 example is reported from one ASX capture, but checksum algorithm, several fields and relay behavior are not independently established. Do not synthesize or reuse on different vehicles. Source warns pin switching can cause electrical damage.

## Acceptance checks for future recorded sessions
- Preserve link type, adapter firmware, ECU identity, direction, time and original frame bytes.
- Match request/reply by session and index; reject ambiguity and truncated data.
- Collect one known active DTC and one known empty list from the same ECU under authorized controlled conditions; compare with OEM/known-good tool.
- Compare two or more safely varying reference signals (e.g. engine speed on stationary vehicle) against independent readings; never promote constant data as verified live measurements.
- VIN, ECU identification, DTC, live data and link readiness are separate capabilities.
- No active commands, writes, clearing, actuator actions, relay switching, or automatic fallback enabled by this note.

## ReCAN continuity
Previous reported Isuzu M55 experiment: 263269 frames, 22 standard IDs; no host-side Autocom exchange verified. Remaining Isuzu/Fuso/Piaggio archives were not available to the local runtime here (external DNS/download unavailable), so do not mark them analyzed. Existing archive branch is independent; do not overwrite it.
