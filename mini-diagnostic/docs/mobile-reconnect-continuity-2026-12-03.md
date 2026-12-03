# Mobile connection loss and recording continuity — 2026-12-03

Owner: do not leave the current screen or reset graphs when Bluetooth or ECU data disappears. Restore connection in place; graph should visibly drop to zero, then resume.

Implemented:
- Three bounded automatic retries of the explicitly started **no-command SPP connection check**, at 2/4/8 second backoff (foreground polling may add up to one second). Wait for Bluetooth availability and selected paired device; cancel on manual cancellation, adapter change or app background. Do not retry metadata, ECU, calibration, clearing or actuator commands. A successful probe still closes the socket and is not an active ECU session.
- Status details provide "Повторить связь здесь" and cancel recovery without changing current navigation, selected system or graph choices.
- Graph sample quality AVAILABLE / LINK_LOST / RECONNECTING, visual zero with red dashed segments and explicit 0* no-signal label; do not convert unavailable data to sensor zeros. CSV quality column and blank values for loss; true measured zero is retained. The capture clock does not reset or extend after a gap; 60 second limit remains.
- Explicit DEMO five-second simulated outage and automatic stream restoration during preview or recording; no actual ECU connection and no generated values in live mode.
- Four regression tests added, existing CSV assertion updated. Exact-head CI and device tests pending.

Not yet implemented: persistent live ECU transport, physical disconnect/ECU heartbeat monitoring and re-establishment of validated read-only diagnostic session. Real unstable-link field tests require that transport. No automatic replay of state-changing operations. Android-only. Branch stacked on #451; no merge or APK claimed.
