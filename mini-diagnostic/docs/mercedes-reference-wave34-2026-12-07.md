# Mercedes W34 — Common Rail and diesel fuel metering

Enriched 87 existing MCM codes: 12 low-pressure supply/fuel temperature, 25 rail and metering valve, 38 injector and common circuits, 12 diesel DPF metering. Static readback verifies all 87 exact identifiers in the existing scoped MCM source tables and the component supplement linkage. No inferred symmetric identifier: 8E020A is excluded because not present in the existing literal table. Three JVM regression tests added, not run locally.

Source text reviewed:
- GF47.00-W-0002H / HC: engine-specific supply description, OM471 serial boundary 032690/032691; general design pressure statements are not operating targets.
- GF07.05-W-6010H / 6011H: Y642 location and PWM, rail limiter location and function.
- SN00.00-W-0003A: OM471.9 BM963 M5B, 1160 bar rail and 2700 bar injection design maxima; conflict with 1100 bar generic limiter description explicitly retained and not used as a test threshold.
- GF49.20-W-3011H: B625/B626 and Y628/Y629, Euro VI diesel regeneration metering separate from rail and AdBlue.
- AR07.00-W-1506H, BE47.00-N-1001-01F: low-pressure leak test with OEM adapters, approximately 5 bar / 30 minutes / stated pressure drop 0.1 bar; not an operating pressure or instruction to apply pressure to high-pressure fuel lines.
- OV00.01-W-1909FA: Y634 and Y642 separate identifiers; no inferred pin assignment. 9D0004 source description conflict retained.

Detailed injector and low/high-pressure subdocuments could not be opened; do not claim their contents or electrical limits. No original connector face or actual wiring diagram verified. No new DTC, live TX, direct power injection, public import, APK, main or production change. Mandatory exact-head CI before integration.
