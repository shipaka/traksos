# CDP+ stage 9 — Android ZIP evidence import

Previous head d0af9163a2aa7710309519724411c746a4398064 passed Android, server and screenshots (47069009187, 47069009188, 47069009186).

Public search 2026-12-03: https://motorcarsoft.com/viewtopic.php?f=214&t=27375 search index includes 26 November post and 28 November replies, distribution via private messages, no public SDK or code license. Direct page inaccessible to this research session. No verified CDP+ truck implementation found. https://github.com/PabloSoage/opendash documents Android support for Scanmatik SM3, a different adapter; not transferable to CDP+. No third-party APK downloaded, no reverse engineering of private code.

Added local file picker support for raw btsnoop or ZIP bugreport containing exactly one supported btsnoop log. Streaming limits: 128 MiB total expanded data, 8 MiB selected log, 2048 entries, no filesystem extraction or upload. Multiple logs rejected rather than merged. Five synthetic tests. Android UI gives actionable error if two logs are present. Only counters and candidate frame types are retained; not a complete capture export, not live diagnosis. Android vendor/version may restrict access or omit the log; ZIPs beyond limits rejected. No modification of hardware or live gate.

Phone-only operation remains required. This tool can review an authorized phone-side reference session if one exists, but cannot create that session or recover a missing proprietary truck command mapping. Live ECU reading still blocked; no additional hardware purchased or required for coding. Latest changes not verified by CI, no merge.
