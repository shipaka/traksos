# CDP+ J1939 reference driver — 2026-12-07

Refs #447. Independent Kotlin implementation of a narrowly scoped static profile for the EOBD-with-OBD-firmware branch. No source binary, vendor data or decompiled implementation copied to repository. No Android Bluetooth binding, APK, ECU I/O or vehicle authorization.

## Direct evidence

Reopened user-supplied diagnosis.dll SHA256 773f2b097d47bdcd23cea0d964daea6d7eba93b40f37159f68df67e673eebd67. Checked CIL method instructions, not merely names. Tokens 0x06001BDA (map), 0x06001BD1 (reset then J1939 branch returns before CAN filter branch), 0x06001BD7 (init), 0x06002257 (PGN high/mid/low byte construction), 0x06001AC0 (request formatting; J1939 skips service byte), 0x0600014F (608V + underscore form only for property true and no positive additional arg), 0x0600014E (CR appending), 0x06003516 (normalized response sender then hex bytes), 0x06005387 (DTC records at byte offset 2, four bytes per record, skips all-zero/all-FF), 0x060027FC (CM, OC, SPN, FMI), 0x0600018A (close). Source firmware OBD_VCI+.hex SHA256 d12fb60e7b27ed819f9858f95c05395297a4ceea667a62f8effffed285f4e16c: 18242 validated data records, address range 0x08000000–0x0807FF04 exclusive, 291848 sparse data bytes. Strings include SAE J1939-21; this does not prove command handler/routing. Cross-check https://github.com/smooker/obd/blob/70059d7417e8be959dc2b754bf864c1af95fb432/firmware/DS150E_FIRMWARE.md#L364 independently lists init literal with unknown role.

## Scope

Fixed PGN set DM12, DM42, DM45, DM48 (emissions/OBD-related faults, not full truck coverage). Standard DM1/DM2, all-vehicle scan and vehicle-specific routing remain separate. ASCII CR encoder, normalized logical reply parser, preserve source and payload, mark old conversion method unresolved, separate no data, invalid and error. The reference driver uses injected port and sequential bounded calls, aborts on unexpected responses, closes after attempted init even on failure. Only synthetic/reference fixtures accept exact Sub/2 logical tokens; original source tests substrings and does not establish exact raw ACK. Timeout values are conservative design choices, not validated device timing. The port contract requires complete normalized reply and independent raw-byte journal; no implementation is wired to production. Close success in tests is not real ECU session confirmation. No guessing transport normalization, cable switching or firmware updates.

Standalone local kotlinc/java smoke compiled and ran equivalent assertions successfully (fixed PGNs, CR, malformed input, multiple ECU source IDs, DTC values, no data, legacy conversion, reserved record, full sequence, init mismatch, timeout, close failure, reset failure, cancel). JUnit methods added, full Gradle/CI pending. No new APK.

## Release gate

Need exact matching CDP+ firmware/hardware, mode property, raw reference host trace and verified physical CAN channel. Only after independent hardware validation and CI, connect the narrowly scoped session to Android's existing retained SPP owner and raw journal; keep active ECU reads unavailable until then. No arbitrary send, DTC clear, write or actuation.
