# CDP+ stage 6 — extended CAN evidence

Reviewed https://github.com/smooker/obd/blob/main/firmware/DS150E_FIRMWARE.md, which reports string observations of short 66A configuration examples for 11/29-bit OBD at 250/500 kbit/s. These are not verified executable truck settings. 18DB33F1 is an OBD functional addressing example, not a J1939 diagnostic route. The remaining fields and relay/response/teardown behavior are not established for a truck. No source binary or third-party implementation copied. Search for public J1939 commands did not yield a verified working CDP+ route.

Implemented bounded observational parser and Android transcript summary; three unit tests added. No live transmission, no live gate change. The new code recognizes an observed command shape, not hardware support or safe authorization. No additional hardware needed for coding.

Previous head cff6a11ebc3429255067fe28be0b49b575b6e287: Android and screenshots passed; general server tests timed out (exit 124, run 47058138373), so no merge. Latest changes not verified. Remaining blocker is a complete truck-specific CDP+ session or vendor API, not standard J1939 parsing.
