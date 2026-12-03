# Official interoperability options — 2026-12-03

Owner requirement remains native Android diagnostics through the existing CDP+/DS150E, without PC or new hardware. No architecture change authorized.

New primary sources:
- https://autocom.se/en/apex-integrations — vendor explicitly describes its historical DLi diagnostic library and newer REST/WebSocket diagnostic integration platform. Public overview is not an API schema, SDK distribution, or evidence of CDP+ access.
- https://autocom.se/en/icon and https://autocom.se/en/golden-ticket — Apex Android/iOS/Windows is planned for Q1 2027; existing ICON supported. This does not establish support for legacy CDP+/DS150E. Swedish Golden Ticket page mentions trade-in of old CDP+ for ICON: https://autocom.se/golden-ticket.
- https://autocom.se/en/manual/hardware — current manufacturer manual describes CLASSIC (formerly CDP+) with Bluetooth/USB and CARS; historical trucks support also described by distributor https://autocomsoftwareupdates.co.uk/vehicle-diagnostics/. Distinguish current vendor support, historical hardware capability, and clone compatibility.
- https://autocom.se/en/manual/functions — built-in Flight Recorder needs a template prepared by a compatible program; no public command or file format is given. Cannot substitute for a direct driver.
- https://autocom.se/en/customised-solutions — manufacturer offers integrations for commercial vehicles and fleet workflows. Public contact info@autocom.se.

Searches for CDP+ 66A extended / 60bc / J1939 host protocol, RP1210/SDK, old Pocket PC client, Flight Recorder format and mobile AutoCow did not yield a verified complete truck command sequence. Pocket PC manual refers to older CDP-Pro/Scan, not proof of CDP+ Android interoperability. Forum wiring reports do not establish host command semantics. No additional PDF technical claims taken from snippets.

Proposed vendor technical inquiry (not sent): Does a licensed legacy DLi or other supported interface expose CDP+/DS150E truck diagnostics to Android, including J1939 DM1/DM2, ECU identity, hardware/firmware and cable requirements, safe session teardown, offline use, redistribution and licensing? Is a legacy protocol specification or SDK available under an integration agreement? Ask for documented compatibility and sample read-only session, not protected software, keys, or firmware.

No live commands, code or hardware purchases in this research step. No claim that Apex can operate the existing adapter. PR #446 remains draft; head 4c7c8e9d066f2780907b587b88f78fbc3522c0d8 was in CI when checked. The unresolved prerequisite remains an authorized truck command/response and physical route specification or reference exchange for exact existing adapter. No request has been sent to manufacturer.

## Follow-up verification — 2026-12-03

Original manufacturer's Russian CDP+ brochure, page 7: https://carmod.ru/docs/Autocom/autocom_info.pdf#page=7 (page image inspected). Original CDP+ supports two HS-CAN channels, multiplexer, K/L, RS485/J1708, Bluetooth 2.1+EDR with SPP and 6–36 V supply; the original Windows application is a software requirement, not evidence that the hardware cannot communicate with Android. These specifications do not guarantee electrical equivalence of DS150E clones or provide the commands for selecting a physical channel. Page 2 documents historical TRUCKS and trailer coverage, not an independent API.

Rechecked DLi/SDK searches in English and Swedish, RP1210/VCILink and command-string searches, patents associated with Autocom, and alternative diagnostic multiplexer patents. No public DLi SDK, legacy CDP+ integration schema or truck command sequence located. Retrieved branches of smooker/obd and panzut/psa-diagnostika: only main exposed; fork-list requests blocked by connector. Patent search mainly yielded industrial designs or unrelated manufacturers; not CDP+ firmware documentation. The repository named autocom-vehicle-diagnostic explicitly disclaims CDP+ hardware verification. No code change or new live capability; no point in adding more offline decoders merely to increase the commit count.

Verified CI state when checked: head 8e363b47b7fe3d0c6f794794a018ac641ae97107, Android 47076396709, server 47076396814, screenshots 47076396713 all in progress. Still need an authorized truck reference exchange or vendor/independent-author protocol documentation. No external message sent.
