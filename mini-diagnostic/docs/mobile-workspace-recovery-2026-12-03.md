# Mobile workspace recovery — 2026-12-03

Follow-up to #454. Preserve selected screens and recording data even if Android recreates an activity or the app is interrupted.

- Saveable navigation: adapter type, previously selected paired-device address, truck maker/family, vehicle type, system, function and tab. Device is matched against current paired devices; no socket, permissions, old positive connection state, active command, or pending retry is restored. No automatic hardware connection after activity recreation.
- Persist graph choices and recording duration by system in local preferences. Validate allowed IDs, maximum six graphs and duration 1–60 seconds; respect explicit empty selection.
- Each recording has a unique ID and immutable partial snapshots. Write a bounded private CSV checkpoint after accepted samples (background IO), using temp file, sync and rename. Final save uses same ID; stale asynchronous checkpoints cannot overwrite longer partial or final files. History prefers final if both exist, labels interrupted partial recordings and permits export, share and deletion.
- Partial recovery is not automatic resumption of measurement after process death. The most recent completed checkpoint is available; an interruption during a write can lose the last uncommitted observation. Disk errors and history limit can prevent saving. Normal lifecycle stop still ends and saves the capture. No new vehicle commands.
- Four regression tests. Previous #454 Android workflow passed; this branch requires its own CI and Android recreation/physical tests. Android only. Stacked on #454.
