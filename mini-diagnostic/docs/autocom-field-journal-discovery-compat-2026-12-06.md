# Field journal compatibility — 2026-12-06

PR 613 added three possible discovery cancellation events to SppProbe before socket connection. The existing identity/metadata journal importer treated every event other than SPP_CONNECTED and TX_OK as invalid. Therefore new otherwise valid identity and metadata logs would be rejected. This regression was found by comparing actual producer and consumer code, not a physical test.

Accept at most one exact discovery event before the connection event. Do not treat it as link evidence, TX confirmation or adapter/ECU response. Legacy logs without this event remain accepted. Unknown, duplicate and misplaced events remain rejected; no changes to payload parsing or transport. Regression tests use the sanitized existing 3201 field identity capture, with each new event, duplicated/misplaced events and missing SPP_CONNECTED. CI and fresh physical log verification pending. No new ECU communication or firmware changes.
