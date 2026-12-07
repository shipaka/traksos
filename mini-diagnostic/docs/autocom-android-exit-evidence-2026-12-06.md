# Android termination triage for Autocom

The Friday journal recorded short successful RFCOMM opens with no vehicle payload; it does not prove a process crash. Existing wire logs can identify socket closure but not why Android terminated a process. Android 11+ provides a bounded history via ActivityManager.getHistoricalProcessExitReasons. The support ZIP now includes android-process-exits.csv, containing UTC timestamp, reason code/name, exit status, importance (up to 32 entries). No trace stream, free-form descriptions, process identifiers or automatic upload. Older Android and unavailable history have explicit markers. A missing record is not proof of stability.

Sources: https://developer.android.com/reference/android/app/ApplicationExitInfo and https://developer.android.com/reference/android/app/ActivityManager .

## Triage
- If UI disappears, reopen the app and manually export the support ZIP. Correlate exit timestamp with START and END in autocom.txt. CRASH / CRASH_NATIVE indicates process failure; ANR indicates unresponsive process; LOW_MEMORY or USER_REQUESTED indicates other classes of termination. Do not infer the specific faulty code line from the exit reason.
- A wire END LINK_LOST without a matching exit points to transport interruption, not necessarily an app crash. An unfinished journal could be process death, power loss or storage failure. Socket connection alone is not vehicle communication.
- For a reproducible crash, collect Android logcat on a development phone with user authorization and redact private data; do not treat absent OS history as a pass.
- Test connection, 60s idle, activity recreation, call, screen off/on, adapter power loss, explicit stop, and export. Verify one real retained socket and no speculative ECU TX.
- The independent CDP+ USB research https://github.com/smooker/obd/blob/main/HOWTO.md applies to a reported FTDI/STM32 unit. Validate actual hardware revisions and use known-good PC traces for route evidence before enabling read-only live ECU requests. USB captures do not establish SPP framing by themselves.

## CI
Unit tests cover reason mapping, bounded chronological export and no-record semantics. Android integration and hardware field tests remain pending. No new ECU requests or firmware changes.
