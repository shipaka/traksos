# CDP+ truck driver stage 3 — 2026-12-03

Search revisited the available CDP+/DS150E projects, manufacturer specifications and alternate generic adapter implementations. Sources:
- https://github.com/smooker/obd — incomplete hardware driver; USB passenger-car observations. The files bt_diag.txt and bt_info.txt describe host Bluetooth diagnostics, not a successful CDP+ protocol exchange.
- https://github.com/autocom-diagnostics/autocom-vehicle-diagnostic — explicitly does not establish CDP/CDP+ hardware compatibility.
- https://github.com/AristarhUcolov/universal-diagnostic-tool — generic transport/adapter support, not evidence of CDP+ command encoding.
- https://www.kernel.org/doc/html/latest/networking/j1939.html and https://www.auelectronics.com/UserManual-SAE-J1939Simulator.htm — directed transport and DM2 response behavior.

Implemented an independent directed J1939 transport observer with source/destination separation, RTS/CTS block accounting, ordered TP.DT assembly, EOMA confirmation, incomplete/abort/timeout handling. Integrated into existing CAN record decoder alongside BAM. Seven new synthetic unit tests, including integration. No CTS or other vehicle transmissions are generated; retransmission is conservatively rejected; the 2-second observation timeout is not a normative protocol timer.

The still-missing CDP+ layer is verified 29-bit channel setup, relay/cable selection, exact request and receive envelopes, and teardown for a truck profile. Do not infer this from public passenger-car examples. No separate custom hardware needed for continued software development. No live ECU route enabled or hardware validation, no APK release, CI results for this head not verified. Work tracked in draft PR #446.
