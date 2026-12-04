# Read-only session lifecycle and reconnect — 2026-12-03

Follow-up to #453. Owner requires no navigation reset or data loss during unstable Bluetooth or ECU stream.

- Transport-independent read-session supervisor: IDLE → OPENING → WAITING_DATA → STREAMING. A socket open alone does not establish a valid ECU stream.
- On health loss, timeout or transport failure: invalidate current parameter epoch, request Close, require explicit successful teardown acknowledgement, then wait 2/4/8 seconds and retry. Open/close have separate bounded deadlines; teardown failure/timeout blocks automatic and manual reopening within this supervisor. Old callbacks cannot revive a previous session.
- Bluetooth unavailable pauses retry consumption. Three retries per failure cycle; reset only after 5 seconds of continuously fresh packets. Manual stop/background cancels reopening.
- Android DEMO workspace now runs this controller using simulated Open/Close effects, preserves graphs and recording, shows phase and retry count, and offers manual retry when exhausted. Simulated acknowledgement is not proof of actual CDP+ teardown.
- Nine unit tests cover first valid data, timeout, late callbacks, confirmed teardown, unavailable Bluetooth, exhaustion, stability reset and background/manual stop.
- No active ECU command or actual physical session binding is added. Real binding must enforce serial callback ownership, finite I/O, verified vehicle-session teardown and firmware/cable/ECU profile evidence. No automatic replay of calibration, DTC clearing, actuator tests or writes. CI and field validation pending. Android only; stacked on #453.
