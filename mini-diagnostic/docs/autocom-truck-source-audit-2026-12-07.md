# CDP+ truck source audit — 2026-12-07

Search: 24 web query records and five GitHub repository queries, including J1939, J1708, ISO11992, 29-bit, terminal, relay, driver, native API and independent clients. Not a count of individual sites read. Reviewed existing Dec 3/4 relay and ISO11992 research to avoid duplication.

## Primary historical specification
https://carmod.ru/docs/Autocom/autocom_info.pdf page 7 (PDF text and screenshot inspected): original CDP+ interface includes two HS CAN ISO11898-2, SW CAN, K/L, J1850, RS485 J1708, TTL/SPI, USB B and Bluetooth 2.1+EDR; rated 6–36 V supply. ISO11992 physical interface not listed. This is original equipment specification, not proof of an individual clone, of electrical compatibility, or of host commands. J1708 physical RS485 path is not a CAN routing mode. No live command or relay mapping inferred.
https://www.dacarsa.net/Imgs/capsulas/Volvo_Trucks/V3_Estructura_de_buses_CAN_SAE_J1587_J1708_y_SAE_J1939.html describes CDP+ diagnostic access via J1708/J1587 in the referenced Volvo context; no native host bytes.
https://autoprogs.ru/diagnostika-gruzovikov-i-kommercheskogo-transporta-remont-elektroniki-223/autocom-cdp-pro-trucks-584/index271.html reports a two-board unit losing RS485 communication to Volvo/Renault while other functions work; anecdotal, not hardware diagnosis.
https://mhhauto.com/Thread-AUTOCOM-CDP-TRUCKS?page=12 indexed report of clone J1708 hardware issue; not independently verified.
https://www.elektroda.pl/rtvforum/topic2465317-60.html reports mixed results from passive ISO7638 cable tests, including Knorr versus WABCO/Haldex; do not reproduce unverified wiring.
https://gtspro.eu/en/diagnostic-equipment/102-autocom-7pin-iso-7638-trailer-cable.html identifies accessory 900.200.693. https://idiag.com.ua/ru/iso-7638-knorr-wabco-haldex-autocom-delphi-launch-nexiq-dpa5-thinkdiag-iso7638/ is a seller claim of a separate active converter. Neither proves accessory internals or verified compatibility with our device. Existing guide already distinguishes converter, route and offline format.
https://pccar.ru/archive/index.php/t-16704-p-2.html lines 2099–2103: independent June 2020 report of attempting CDP K-line ECU emulation, receiving some bus data but failing to establish session. No host command sequence posted in the inspected passage.
https://autocom.netlify.app/en/apex-integrations describes historical DLi library and modern API boundary; no public native CDP SDK recovered.
https://github.com/davidnnaji/J1708_T4: vehicle-side J1708 library, not CDP; acronym CDP in J1587 transport means Connection Mode Data Transfer, not Autocom hardware. Do not treat these search hits as device protocol.

## GitHub source screening (new)
- https://github.com/rafik3603/Carens-OBD-Pro: README claims USB DS150E. Actual app/src/main/java/com/example/data/obd/BluetoothObdManager.kt lines 844–927: USB enumeration only; connectUsbDevice uses delays and printed init messages, never opens USB or sends command, sets CONNECTED then starts virtual sensor loop. Bluetooth branch uses ELM AT commands. Not evidence of real CDP communication; no code imported.
- https://github.com/rapfm121-cpu/Ds_150.pro and https://github.com/Ash0123/Ds_150.pro: identical README blob d2662edc1352663e611676b4fb19ff390173aaa3, HTML dashboard uses Math.random for serial, RPM, speed and other readings. Not independent implementations or actual CDP driver.
- https://github.com/radmanboris100-byte/delphi-vci-obd2: repository tree only LICENSE/README; generic claim, no implementation.
- https://github.com/SenseiIssei/Caruspex explicitly excludes proprietary DS150E interfaces in indexed README.
- smooker/obd current branch inventory only main; public capture tree contains one live CSV and firmware notes, no separate truck capture identified.
- panzut/psa-diagnostika remains the independently inspected USB passenger profile; no 29-bit truck sequence from this source.

## Decision
No new verified native truck opcode recovered. Documentation-only change; do not add speculative commands or duplicate existing route guidance. Current implementation distinguishes real adapter socket and ECU evidence. For next search prioritize actual host TX/RX traces for exact adapter firmware and authorized DLi documentation, not generic J1939 decoders or dashboard demos. No live code, no firmware, no APK, no hardware test. CI pending.
