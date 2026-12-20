# Mini · Existing Autocom log acquisition lane (20 December 2026)

#447 / #432. Trucks, tractors and trailers only. No protected data recovery,
application execution, config modification, diagnostic transmission or replay.

## New source evidence from the owner's actual Main.exe.config

SHA-256 `8489ee6368d5a5ff32b133f4887aae3eea09da209056ea919b31629abb2a40c1`.

- `IsLog4NetEnabled=True` is present in application settings.
- `ObdLogger` is configured at DEBUG, wired via a buffering appender to a rolling
  file named `Obd.log`. The buffer is configured for 512 events, nonlossy;
  file max size setting 10 MB, three backups, rolling style Once.
- `CommunicationHubLogger` is configured at DEBUG, wired to
  `CommunicationHub.log`, Size rolling style, 2 MB, three backups.
- `AppLog.log` is configured as a rolling file appender, 10 MB, ten backups.
  There is **no direct reference** to that appender in the observed root
  logger configuration. Its actual use is not established.
- The configured path pattern for each is the application's
  `%folder{ApplicationData}` converter plus that filename. The converter
  is implemented in Main; its actual resolved subdirectory is unknown.
  Search ApplicationData/local app data and Autocom installation, without
  invoking it. Configuration is not proof of actual logging or payload contents.

The other already-recorded investigation also mentions potential EOL_HW_dll.log
and VCILinkNET_*.log names; these are search hints, not confirmed files.

## User-side collection, ordinary existing logs only

Open Windows Explorer and enter `%APPDATA%` in the address bar. Search for
Obd.log, CommunicationHub.log, AppLog.log and their numbered backups. Repeat
in `%LOCALAPPDATA%` and the Autocom installation directory if necessary.
Check the files locally; logs may contain vehicle or personal identifiers.
Share only authorized relevant logs, preferably in a ZIP. Do not copy
credentials, change logging settings, run unexpected EXEs, or send commands.

Optional Windows PowerShell locator (lists paths, sizes and dates only):
```powershell
.\Find-AutocomLogs.ps1
```
Run from the script's folder using ordinary approved execution settings.
If script execution is disallowed, use Explorer instead. No policy changes
are needed. The script searches bounded roots/depth, does not traverse
reparse points or copy/send files and accepts an explicit `-Root`.
Windows PowerShell execution has not been tested in the Linux workspace.

## Offline lead intake

```sh
python tools/autocom_log_evidence_probe.py \
  --config /private/Main.exe.config \
  --scan-zip /private/Mini-HD-Select.zip \
  --hd-queue /private/Mini-HD-clear-profile-queue.csv \
  --trailer-matrix docs/trailer-module-coverage-matrix-2026-12-04.tsv \
  --log /private/Obd.log /private/CommunicationHub.log
```

The actual configuration was parsed and the exact HD anchor+queue validated
(855 full HD keys, 627 distinct names), plus 38 trailer reference entries.
The Library filename search has not found actual log files yet. With no logs
supplied, the real baseline has 0 log files, 0 exact read/erase procedures.

Intake recognizes the two declared standard log4net line layouts (full
timestamp, thread, logger, message). It keeps unsupported layouts separate,
counts bounded exact HD name and trailer reference leads, and flags structural
R/E-shaped rows or explicit TX/RX/Read/Write marker shapes only inside recognized
layouts. It does not interpret opaque rows, pair arbitrary directions into
a session, infer full profile identity from one name, or mark a procedure
approved. The private report lists candidate line numbers/fingerprints;
payloads and log text are never emitted. Duplicate byte-identical logs
count once. A trailer module string or reference is never a hardware/
software/protocol variant identity. Exact observed or selected-procedure
evidence still goes through the independent intake in #2088.

13 synthetic tests cover graph/setting extraction, secret exclusion,
unknown layout, exact names, trailer ambiguity, explicit marker separation,
UTF-16 text, and bounded reference count. No synthetic data mixed into actual
baseline. No TX, no new commands or runtime enablement. Source lines remain
private; no Autocom code/assets committed.
