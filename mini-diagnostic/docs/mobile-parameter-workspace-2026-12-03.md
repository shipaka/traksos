# Mobile parameter workspace — 2026-12-03

Owner priorities: fuel/air diagnostics grouped together; low-side before/after filter and pump inlet, high-side rail requested/actual, boost requested/actual, injector correction and engine context. Separate graphs per compatible unit. No ECU PIDs or sensor availability claimed from semantic catalogue.

Implemented Android Compose only:
- Six clickable function tiles with drawn icons. Parameter workspace with group expansion, multi-graph selection (up to six), synchronized time axes and explicit units, colored legend, current values, gaps when missing, and DEMO switch off by default. No automatic demo substitution for real data.
- Engine, brakes, suspension, SCR/DPF and transmission catalogues; unknown systems remain empty. Six-cylinder correction example is illustrative, actual count and units must be obtained from the ECU profile.
- Capture duration 1–60 seconds; one observation per monotonic second bucket, UTC timestamps, early stop, no invented backfill, missing or non-finite values blank. Navigation disabled during recording; system back or background stops and saves partial data. No ECU commands.
- Private local CSV history (up to 50 recordings, no silent rotation); manual save via Android document picker, explicit share via Android chooser after export; local deletion with confirmation. CSV uses UTF-8 BOM, semicolon, decimal dot, source label, system, UTC, elapsed milliseconds, second, planned duration, early-stop flag, channel IDs and units. Demo values are always labeled DEMO. No upload or background recording.
- Ten regression tests added; device UI and exact-head CI still to be verified. No APK or main merge claimed.

Remaining: verified live transport/profile, sensor mapping and units, per-cylinder/axle availability, actual 1 Hz throughput, live-data loss detection, chart/device UI validation, history graph replay. Real capture is not enabled. Separate stacked PR based on #449; do not merge until dependencies and checks succeed.
