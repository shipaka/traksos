# Autocom service generation audit — 2026-12-06

Previously an obsolete onStartCommand delivery could call stopSelfResult using the newest Android start ID even though the current session owner had moved to a different generation. An obsolete task-removal callback could also unconditionally request stopSelf. A stop-notification delivery for an inactive owner could leave an idle service running.

Introduce a pure lifecycle decision gate: only matching current owner requests start the transport; duplicate starts and stale requests are ignored while the owner is active; a current notification stop requires a matching service generation; an inactive owner stops idle service. Health polling stops when the owner is inactive or mismatched. Obsolete task-removal callbacks do not stop a different active owner.

Tests cover delayed starts, stale stop notification, valid start, duplicate start and idle stop. Actual Android service delivery ordering, screen rotation, incoming call, rapid disconnect/reconnect, notification stop and task removal still require physical/instrumented testing. Generation numbers remain process-local; this does not prove notification identity across process restarts. No change to firmware, ECU traffic or journal retention. CI pending.
