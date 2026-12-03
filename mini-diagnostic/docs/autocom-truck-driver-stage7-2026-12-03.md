# CDP+ stage 7 — standard read session, transport boundary

Previous revision ed6cdcc799c4c5bd9b14897adc881b66836e5038 passed Android, server and screenshot workflows. Android run 47061700443, debug artifact 15698260410. No live reader in that APK.

Public search repeated for CDP+, DS150E, J1939, extended CAN and vendor SDK. References: https://github.com/smooker/obd/blob/main/HOWTO.md and firmware/DS150E_FIRMWARE.md (research, no validated truck route); https://github.com/autocom-diagnostics/autocom-vehicle-diagnostic (CDP+ hardware compatibility explicitly unestablished); https://github.com/AristarhUcolov/universal-diagnostic-tool/blob/main/docs/ADAPTERS.md (CDP+/DS150E not supported); https://autocom.se/en/air-information/hardware (hardware feature list, not CDP+ wire protocol). Public equipment specifications and printed diagnostic reports do not contain host-to-VCI commands.

Implemented J1939ReadSession: a transport-neutral typed read workflow, target-specific DM2 request, active/stored payload separation, validation of source and PGN, explicit no response versus confirmed empty response, cancellation, close on every path and explicit close failure. Seven synthetic unit tests. No physical implementation of J1939ReadPort is supplied; transport must enforce deadlines, establish cable/channel mapping and perform real ECU session teardown. No arbitrary TX, clear, write or scan. No live gate change. Latest tests not verified yet.

Remaining prerequisite to physical driver: documented CDP+ truck wire format or complete authorized reference read-only session on existing adapter and correct truck cable. No new custom hardware needed. Further offline helpers alone cannot resolve this. No merge or APK release claimed.
