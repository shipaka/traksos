# CDP+ stage 5 — newly located Bluetooth evidence

Stage 4 head 28c92579ffde23e9e3305fd11f5eb85b669bfe passed all three CI workflows; Android run 47054429484, debug APK artifact 15695165388. No physical vehicle read claim.

Newly inspected https://github.com/smooker/obd/blob/main/TEST_RUN.md and https://github.com/smooker/obd/tree/main/tools (ds150e_lib.c/h). The author reports an actual Bluetooth SPP Linux session with DS150E and Mitsubishi 4N13 on April 30, 2026. A close-session command precedes CAN setup. Parameter responses use a hex index and decimal bytes in the author's test report; the C parser instead uses hex tokens and the data were frozen, so this is not a robust generic implementation. The reported adapter acknowledgement alone cannot prove zero DTCs. CAN setup uses fixed trailing fields from a passenger-car trace and does not demonstrate J1939 29-bit configuration or truck relay mapping. No external GPL implementation copied.

Implemented CdpReplyParser independently for observed decimal parameter envelopes, adapter status and errors, and integrated into offline wire classification, including candidate session close. Four new tests. No active command added.

Alternative route checked: https://github.com/AristarhUcolov/universal-diagnostic-tool/blob/main/docs/ADAPTERS.md explicitly lists DS150E/CDP+/WOW Snooper as unsupported. Public J2534 material for newer Delphi BlueTech/Autocom ICON is not a CDP+ driver.

Remaining: truck-specific VCI setup, routing and response evidence. One complete read-only session captured with existing licensed software, adapter and correct truck cable is the shortest route to new evidence without purchasing a separate bench. No arbitrary send or automatic scan. No merge, latest changes not yet CI verified, no new APK claimed.
