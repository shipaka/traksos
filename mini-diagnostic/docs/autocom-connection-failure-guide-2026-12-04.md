# Autocom — connection failure guidance in the Android metadata probe

04.12.2026. Follow-up to merged PR 473.

## Evidence and distinctions
- smooker/obd ANALYSE.md, blob dac6dba9838e595f840d238fc774d6e42d4bd52c, lines 422–429: nine firmware strings covering cable, voltage, initialization, five-baud, keywords, session maintenance and arbitration ID. These strings are not validated universal command semantics or proof of a physical cause. Numeric 121 and 255 remain ambiguous; not interpreted as success or no faults.
- https://autocom.se/en/manual/functions — System Scan distinguishes response without stored DTC, response with DTC, ambiguous identification and no response. A grey result does not prove a defective ECU.
- https://uds.readthedocs.io/en/latest/autoapi/uds/message/nrc/ — 0x78 pending, 0x21 busy and 0x25 subnet component no response are distinct ECU-layer NRCs. No inference from CDP+ numeric text.
- https://docs.kernel.org/networking/can.html — independent CAN controller error information (including bus-off) is distinct from a generic VCI arbitration message. No automatic bus restart or bitrate changes.

## Implementation
AutocomFailureGuide is presentation-only; maps existing driver failure codes to Russian explanations. Exact single CR-delimited documented text can add a preliminary hint only on UNEXPECTED_REPLY, with untruncated last-TX reply chunks, bounded to 65 bytes. Rejects multiple/partial/malformed strings, no case normalization. No raw identifier leakage in hint. AutocomHome retains the existing technical code and trace, adds the guide to the existing report; no driver, command whitelist, retry, route selection or hardware changes. Hints do not establish ECU health or diagnose physical causes. Current main snapshot 11a36b3f64fd25c88262ec57fca75112c5dd6aa0 was retained, six added follow-up files preserved from ce91ad15bf51571b8b28a06d436cb67dca94129d; no main modification.

## Verification
Local Kotlin 1.9 JVM compiled the exact helper and executed all six test method bodies through a small assertion harness (JUnit library unavailable locally; not a Gradle/JUnit or Android run). All six passed. Local git blob hashes: helper 23d9973f79c02277c445e1e451e1432d0230e384; JUnit test source 4c95d700069a29dd7bf8da03d965f57a74556176. Full UI build, Android tests and hardware validation remain required. Actual diagnostic commands and retry logic unchanged.
