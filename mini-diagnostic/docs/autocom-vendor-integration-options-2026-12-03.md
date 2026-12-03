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
