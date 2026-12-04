# Mobile parameter stream watchdog — 2026-12-03

Follow-up to #452: separate physical link and freshness of ECU parameter data. User requires remaining on the current screen with graph and recording continuity during unstable connectivity.

Implemented transport-neutral MiniParameterStream:
- Monotonic phone timestamps, source identity and per-connection epoch. Old, wrong-source, duplicate/out-of-order and pre-start packets rejected. Adapter ACKs alone cannot establish flow.
- Watchdog expires at 2500 ms without a valid parameter update (configurable 1000–10000 ms); distinguishes LINK_LOST, RECONNECTING, DATA_STALE and AVAILABLE. Equal measured values in distinct new packets are valid. Individual channels expire; invalid/missing values are not manufactured.
- Recording samples a new observation once, without reusing last values for missing seconds. DATA_STALE uses existing visual zero and dashed loss marker; CSV quality flag and blank value rather than false sensor zero.
- Android DEMO workspace uses the watchdog; separate five-second link outage and silent-response stall controls; last valid packet age and count of channels without new data. Persistent header labels demo stream status independently of actual hardware link. Graph selection, timeline and recording timer remain unchanged.
- Seven new regression tests. No real ECU transport or automatic state-changing command replay enabled. Actual firmware-specific transport still requires validated CDP+ truck protocol; Android CI and physical tests are pending. Separate stacked PR based on #452.
