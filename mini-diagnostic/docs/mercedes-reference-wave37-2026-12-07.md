# Mercedes W37 — timing synchronization and engine brake

31 existing exact MCM keys enriched: seven B600/synchronization, four B601, five Y635, fifteen engine brake. All 31 keys statically matched against the existing MCM literal reference tables; no new inferred identifier. Three JVM tests authored; not run locally.

Reviewed direct WIS HTML:
- GF03.20-W-4100H and GF05.20-W-4105H: BM963/964 OM470.9/471.9/473.9. B600 inductive, left timing case; B601 Hall near cylinder six. Flywheel pitch 6°, gap 18°.
- GF07.00-W-3002H: same engine family, 12 regular camshaft grooves with 30° spacing and additional compression-stroke marker; backup B601 if B600 fails. These are geometry, not permitted phase error.
- AR07.16-W-1005-02H: factory TDC identification and locking reference for these three engines. No reproduced illustrations, timing-setting procedure or assumed pinout.
- GF14.15-W-3000H: same engine family BM963/964, M5U/M5V; Y624/Y625 oil supply to brake elements of cylinders 1–3 and 4–6.
- GF07.08-W-4110H: MCM engine brake, CPC request, boost/EGR at highest braking stage.
- GF07.16-W-0003MD and GF07.16-W-2023MDF: OM936 system overview, separate Y635 and Y637; detailed GF05.20-W-2110MD, GF14.15-W-3000MD and OM936 sensor descriptions not verified.
- AR05.20-W-6290H/0001MD are index references only; no axial clearance or sensor resistance/voltage inferred.

No original wiring or connector-face images verified. No active braking tests, teach-in, live TX, universal engine fitment, new DTC, main/APK/VPS edits or publication. Fresh exact-head CI required.
