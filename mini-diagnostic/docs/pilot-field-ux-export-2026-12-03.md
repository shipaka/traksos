# Pilot field UX and export — 03.12.2026
Stacked on #460, not a competing implementation. Preserve approved four-tab navigation, logo, graphites/orange, adapter and ECU safety gates. Reuse existing truck artwork; dashboard hero and area captions, transport activity animation only while a real probe is pending. No new vehicle commands, relay operations, clearing or actuation.

## Completed in this change
- History retains Autocom wire journal access independently of currently selected adapter (including ESP32). Existing offline review remains available. Pilot/debug home shortcut shows count and leads to existing History; production home unchanged apart from approved visual refinements.
- Export names carry APK version code and local timestamp. Raw format unchanged for existing parsers. Export is explicit, never automatically sends identifiers. Capacity visible; warning from 45/50 sessions. Pause pending link retry before export/deletion confirmation; deletion remains explicit. Existing local persistence and limits unchanged.
- Indeterminate transport spinner shows pending Bluetooth status only, does not imply actual ECU scan.

## Acceptance for 04.12 field trial
1. Signed pilot with stable package/certificate, increasing code, verified APK and configured HTTPS endpoint per #460; first export old history. Do not uninstall just to install a new ephemeral debug APK. Actual signing, server publishing, and install-over-existing not performed in this change.
2. On stationary vehicle using confirmed OEM cable and qualified operator: first no-command Bluetooth check. No active vehicle session or reset/clear/actuation. Experimental metadata/passive stand modes remain isolated; no unverified ECU commands. Verify raw journal after a success, error, and cancel; check no unexpected transmissions.
3. Switch adapter, open History, confirm same Autocom count, export, attach reviewed TXT to the private chat; check timestamps, directions and terminal outcome. Export before clearing; raw values may contain identifiers. Keep original locally. The unknown-response queue and private history remain separate.
4. UI acceptance on narrow Android screen and large font: dashboard crop, all four tabs, long titles, progress only during actual transport probe, no overlap, update card, file picker cancel. Validate actual APK screenshots; no visual acceptance is claimed here.
5. Own ESP32 real ECU capture and CDP+ live ECU read remain separate hardware validation blockers; the existing journal is Autocom wire data, not complete vehicle diagnostic evidence. No claim of full field readiness.

CI and physical acceptance pending; no merge or deployment.