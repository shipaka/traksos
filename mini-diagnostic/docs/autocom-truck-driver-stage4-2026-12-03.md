# CDP+ truck driver — stage 4, 2026-12-03

Owner priority: first real vehicle connection without building custom test hardware.

Verified CI: head c64cd4dc864fc8f5f8fc74ceac6d63c130e9fb passed Android demo, general checks and screenshots. Debug APK artifact 15692819540, run 47051277867. This is a Bluetooth/offline test APK, not a live reader. The subsequent UI and helper changes have not been verified by CI.

Public source review:
- https://autocom.se/en/manual/installation confirms SPP pairing and virtual COM over USB.
- https://autocom.se/en/passthru describes ICON, not a supported CDP+ J2534 transport.
- https://github.com/smooker/obd/blob/main/HOWTO.md and README.md explicitly describe an unfinished client, not a known complete truck initialization. Relay/pin semantics cannot be inferred safely.
- https://github.com/autocom-diagnostics/autocom-vehicle-diagnostic explicitly disclaims CDP+ hardware verification.
- https://github.com/AristarhUcolov/universal-diagnostic-tool supports other documented transports; no confirmed CDP+ command protocol.
No verified public CDP+ J1939 initialization, channel configuration, data envelope and teardown located in the reviewed sources.

Changes: main Autocom action is the no-command Bluetooth test; isolated experimental operations moved to additional checks. A stationary vehicle using the correct documented cable may power the adapter for this transport-only test, with no competing client. No live ECU commands added. New wrapper combines existing USB review and FTDI extraction: python tools/review_autocom_session.py capture.pcapng --bus 1 --device 25 --output private-review (bus and device are examples, select actual values). Existing authorized diagnostic software may provide a reference capture without special test equipment. Only counts in review-summary.json; raw capture and frames remain private and must be reviewed before any sharing. No replay. No requirement to buy a bench.

Remaining blocking evidence: actual CDP+ hardware/firmware and a complete authorized read-only truck session, or equivalent documented vendor API. A tested driver cannot be claimed from a Bluetooth socket and standard J1939 decoders alone. Do not remove the live gate on guesses. No merge or release; latest changes await CI.
