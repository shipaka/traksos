# Autocom SPP background session — 04 Dec 2026

A successful transport link remains owned by a private Android connectedDevice foreground service, not by the Compose screen or Activity. Starting is initiated by the visible app only; no automatic restart on boot/process death. Shared journal ownership prevents simultaneous standalone and retained sessions. Only passive RX, no ECU command writes or new diagnostic capability. The original socket-open timeout stays in force; there is no inactivity timeout for an established link. The notification exposes explicit disconnect if notifications are allowed. A call, screen lock, or switching to another app must not close SPP. Task removal, explicit disconnect, Bluetooth off, lost permission/bond, physical link loss, export, or switching adapters end the session. A real failure allows bounded retries when the app is visible, not autonomous background polling of ECU. Android may still terminate the process; no uninterrupted guarantee. Isolated identity/metadata/passive probes keep their existing bounded lifetimes and stop when the Activity goes into background.

## Physical acceptance (not yet executed)
- Connect to the paired Autocom; check VCI connected / ECU not connected.
- Return to launcher, take a call, lock/unlock for 5 minutes, reopen the app: same socket/session, not a new SPP_CONNECTED event, no artificial APP_BACKGROUND close.
- Rotate/recreate Activity: show actual service state and the same adapter; no second socket.
- Disconnect from app and notification; no automatic reopen. Test Bluetooth off, adapter power loss, bond removal, export and task removal; state must reflect actual loss. On return retry only the same adapter if appropriate.
- Check Android 12–16 service permission/start behavior and notification denial; foreground service still has OS visibility via system task manager where applicable. Verify raw journal and ZIP, no TX in ordinary link mode.
- Run CI and signed APK security guard. Validate service is not externally exported and no extra location/ECU permissions are added. No release or hardware confirmation yet.

Android guidance: https://developer.android.com/develop/connectivity/bluetooth/ble/background and https://developer.android.com/about/versions/14/changes/fgs-types-required .
