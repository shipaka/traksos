# Autocom field test — retained SPP (2026-12-04)

User-exported APK v2 journal: 25 link sessions, all SPP_CONNECTED, no TX or RX; start-to-connected 146–801 ms, connected-to-end 3–57 ms (journal timestamps). Adapter identity is not included, so results cannot be assigned to individual devices. Previous behavior explicitly closed the socket after the link probe. No ECU session or metadata exchange was demonstrated.

## Change
Foreground link mode retains one RFCOMM socket after success, with one receive-only worker and bounded unsolicited RX capture (4096 bytes); no ECU TX, no new command authorization. The 15-second open deadline is removed after successful open. Vehicle selection and in-app navigation do not close the socket. User disconnect, adapter change, background, or explicit disconnect-and-export close it with a named journal outcome. EOF/read exception closes the session and requests bounded link-only retry; stale callbacks are epoch-guarded. Standalone metadata/identity/passive probes remain bounded and separate. The UI distinguishes retained transport from historical tests and ECU status. Background retention is intentionally not implemented.

## Acceptance on phone
1. Pair Autocom, open app, connect; VCI shows connected, ECU not connected. Wait at least 60 seconds; choose vehicle, return to connection screen, switch tabs. Connection remains open.
2. Disconnect manually; no auto-retry. Export journal and verify SPP_CONNECTED followed by USER_DISCONNECTED or JOURNAL_EXPORT after the real dwell time, not milliseconds.
3. Repeat with second adapter; power off adapter and check LINK_LOST/retry (or Bluetooth unavailable), then turn power back on. Check actual device-specific journal separately. Test background/foreground, adapter change and export; no stale connected status.
4. Check metadata independently using existing explicit confirmation and compatible hardware. Do not equate transport success with ECU read.

CI and hardware validation pending when authored; main merge requires successful checks. No raw user log or session IDs copied.
