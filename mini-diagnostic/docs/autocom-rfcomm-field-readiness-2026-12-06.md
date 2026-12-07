# Autocom field readiness — 2026-12-06

## Evidence and limits
- Official Autocom hardware and software manuals: https://autocom.se/en/manual/hardware ; https://autocom.se/en/manual/software ; https://autocom.se/en/manual/installation . USB and Bluetooth SPP are supported; a COM link is not a documented ECU command API.
- Android RFCOMM connection guidance: https://developer.android.com/develop/connectivity/bluetooth/connect-bluetooth-devices ; https://developer.android.com/reference/android/bluetooth/BluetoothAdapter . Cancel system-wide discovery before connect; Android 12+ cancellation requires SCAN permission. The patch requests CONNECT and SCAN on initial permission flow, logs cancellation outcome, and keeps connection possible with CONNECT alone.
- Independent research: https://github.com/smooker/obd/blob/main/HOWTO.md . Reports a particular FTDI USB 0403:d6da/STM32 unit; do not generalize to all CDP+ clones. Verify PCB revision, transceivers, relay matrix and cable continuity on the actual device. USB framing is not automatically equivalent to SPP framing.
- Friday journal summary (existing autocom-field-test-retained-spp-2026-12-04.md): 25 connected SPP sessions, 146–801 ms to connect, closed 3–57 ms after connect, zero TX/RX. Previous code deliberately closed successful probes. Current main owns the retained receive-only socket via MiniSppForegroundService; Activity ON_STOP only cancels isolated probes. Removing task explicitly ends service. Physical validation still pending.
- AutocomTruckReadCore is an offline/standard protocol layer, not a stock CDP+ command encoder or ECU transport. MiniConnectionStatus explicitly reports ECU not connected. Do not promise live reads or transmit speculative relay/firmware/ECU commands.

## Field acceptance (stationary vehicle, штатный кабель)
1. Pair in system settings, close any competing diagnostic client; open app, select adapter, connect. Record discovery event and SPP result.
2. Hold 60 seconds; choose vehicle, switch tabs, lock/unlock, take a call and return. Confirm same actual socket/session, no silent disconnect or duplicate reader.
3. Power adapter off; verify EOF/IO failure, clear VCI status, bounded retry; restore power and check recovery. Test deliberate disconnect with no retry.
4. Save support ZIP (currently deliberately disconnects retained SPP to finalize journal); check session durations and reason, not just status label. Capture Android crash stack if process exits.
5. Check on a second hardware revision, and separately on USB with known matching cable. No blind TX. To enable ECU read, require verified adapter identity/firmware, matching transport transcript, independently verified routing and ECU response; first validate on bench. No ECU write, clear, actuation or programming during first read pilot.

## Regression
- Android 12+: CONNECT+SCAN granted, CONNECT only, both denied, SCAN revoked mid-connect.
- Android <=30: legacy permission route.
- Discovery already active, no discovery, cancellation fails, user cancels during connection, 15s timeout, remote EOF.
- Check CI before merge. Physical testing is not replaced by CI.
