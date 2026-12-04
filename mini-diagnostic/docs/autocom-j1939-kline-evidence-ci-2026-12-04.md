# Autocom — J1939/K-line evidence and regression audit — 04.12.2026

Continuation of PR 473. No new DTC entries, live commands or electrical authorization. The goal is to distinguish vehicle-layer evidence from the adapter command envelope, not to implement ELM327 or generic J2534 commands on CDP+.

## Source review
- https://docs.kernel.org/networking/j1939.html : 29-bit CAN identifier separates source address and PGN. PDU1 PF < 240 carries destination in PS (not part of PGN); PDU2 PF >= 240 uses PS as group extension. NAME and dynamic address claim are separate from physical ECU identity. Transport reassembly and address contention must be handled. Linux SocketCAN J1939 is a suitable independent bench reference, not a CDP+ transport or proof of its firmware support.
- https://microcontrol-germany.github.io/j1939-stack/j1939__diag_8h.html : reference implementation identifies DM1 (65226) and DM2 (65227) and documents periodic DM1; no passive DM1 or empty capture can establish that a whole truck has no faults. DM2 is historical data. Existing TrakSOS TruckJ1939Inventory and reassembly recognize recorded DM and NAME, not live Autocom. Retain source address and keep address-claim conflicts distinct.
- https://standards.iteh.ai/catalog/standards/iso/9af79d0b-da74-41cc-92da-7d0593b048e3/iso-14230-2-2013 : ISO 14230-2 distinguishes 5-baud and fast initialization. Do not equate ASCII command 60b with either mode. A K-line payload frame does not show the actual initialization waveform, keyword exchange or wiring.
- https://www.scandoc.org/en/develop/elm327.html : reference examples of initialization timing and keyword recognition are ELM327-specific, not Autocom commands. Do not send AT commands to CDP+.
- https://www.fcarusa.com/TechSupport/FAQ/intro-j1587-j1708-standard-fault-codes : distinguishes J1708/J1587 fault identity MID + PID/SID/PPID/PSID + FMI. This supports retaining these namespaces rather than mapping to SPN/FMI on the basis of number alone.
- https://autocom.se/en/passthru and https://autocom.se/en/manual/hardware : official PassThru for ICON, not proof of CDP+ J2534 or RP1210 interface.
- https://github.com/Ydjin1984/automotive-protocol-re : new candidate methodology for analyzing authorized traces and isolated simulation. Repository description advertises KWP/ISO9141/J2534, but no independently confirmed CDP+ implementation or truck session was found; source not fully audited. No code imported.
- https://github.com/smooker/obd/blob/main/HOWTO.md : K-line on roadmap. No verified CDP+ relay/init/J1939/J1708 command sequences in reviewed public sources.

## Concrete capture requirements for Autocom
Observe the same licensed, read-only action in two separate layers: host-to-VCI USB or Bluetooth, and vehicle-side bus through an independent passive recorder. Record capture completeness and clock basis, known ECU model/revision, VCI hardware/firmware, cable article, electrical interface and actual bitrate. Do not publish identifiers or original payloads without review. Associate events only with recorded timing/addresses, not with guessed command family.

For a J1939 reference session: start with passive observed address claims and DM1, then reference software's permitted historical-DTC read. Compare the recorded source address, full reassembled message, DTC count and exact SPN/FMI/occurrence with the report; distinguish broadcast DM1 from responses, unrelated frames, incomplete transport, zero confirmed codes and silence. No automated address scan or requests by TrakSOS.
For K-line: independently record line-level initialization and the subsequent byte stream. Confirm which initiation type the reference software used and retain request/response address, format, checksum, timing and keyword evidence. Existing MiniKwpTrace/MiniKlinePassive parse recorded KWP data; neither validates actual line initiation nor enables VCI control. Do not infer voltage or connector pinout from a protocol name.
For J1708: preserve exact original message boundaries and checksum, MID, diagnostic namespace and status. A J1939 parser cannot be substituted. Trailer ISO11992 must not be treated as J1939 automatically.

## CI findings and fixes
Previous head 140ab2fae8b87e2741ee9262bebdf400de687811: demo job 144565582262 failed (452 Android tests, 3 failures); bench-firmware, test and screenshots checks succeeded. See https://github.com/shipaka/traksos/actions/runs/47193575701/job/144565582262 .
- MiniCaptureInspectionTest.canContainerDoesNotIdentifyProtocolOrEcu: line 16 still expected no side CAN candidates. Updated expectation to explicit CAN_WINDOW_UDS only.
- TrailerOfflineCanImportTest.routeAddressAndLossGuards: line 34 still rejected side route. Included side route in the full positive import matrix (three formats, history, unknown code journal) and all address mismatch and capture loss guards; unknown route still rejected. No relaxation of physical/live safety.
- TruckBulletinCatalogTest.allisonContinuationAndNewBulletinsStayScoped: line 135 expected PDF #page=126, but links had #page=1251 due to incorrect concatenation. Corrected all 76 anchors from 1251..1311 to 126..132. Reopened OEM manual OM8491EN at https://capacitytrucks.com/wp-content/uploads/2026/01/Allison-5th-6th-gen-Controls-Manual_3000-and-4000-Series.pdf, visually verified zero-based PDF pages 125 and 131, including P0968/U1403. No change to DTC content/count.

New CI status must be checked separately. No rerun manually triggered, no main merge, no claim of successful Android build or physical Autocom connection.
