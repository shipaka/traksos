# CDP+ independent driver core — 2026-12-03

Owner priority: develop software first; do not require a separate ESP32 box or a custom bench purchase to continue programming. A real stationary-vehicle validation remains necessary before release of any live ECU route.

Sources: https://github.com/smooker/obd/blob/main/HOWTO.md (observed USB framing and metadata exchanges; incomplete initialization, relay risk, not a Bluetooth driver), https://github.com/autocom-diagnostics/autocom-vehicle-diagnostic (generic UDS/ISO-TP foundation; no CDP+ hardware verification). No external implementation code copied.

Changes: AutocomMetadataDriver is transport-neutral; Android SppProbe now delegates its existing isolated metadata mode to the driver. The existing allowlist is unchanged. Strict bounded reply handling, timeout, cancellation, extra-input rejection, no retry, TX/RX trace, and five synthetic tests. No new vehicle commands or live enablement; no arbitrary transmission interface exposed to users. Driver does not prove CDP+ clone equivalence.

Next programming stages: review public full initialization recordings and distinguish adapter command groups, relay/channel mapping and ECU payloads; create independent offline fixtures and a narrowly scoped J1939 read-only route once the wire format and hardware mapping are established. Reuse existing decoders and catalog. Never guess relay or pin selection or replay unknown sessions. Validation may use existing adapter, suitable manufacturer cable and a stationary vehicle with technician; isolated checks before active ECU traffic remain mandatory. No hardware purchase requested.

No tests executed locally; CI and physical compatibility unverified. No merge or APK release.
